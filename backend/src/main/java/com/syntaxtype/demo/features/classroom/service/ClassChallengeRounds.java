package com.syntaxtype.demo.features.classroom.service;

import com.syntaxtype.demo.core.enums.ContentGame;
import com.syntaxtype.demo.core.util.CsvExport;
import com.syntaxtype.demo.features.classroom.dto.ChallengeRoundDtos.AnsweredView;
import com.syntaxtype.demo.features.classroom.dto.ChallengeRoundDtos.CheckReply;
import com.syntaxtype.demo.features.classroom.dto.ChallengeRoundDtos.CheckRequest;
import com.syntaxtype.demo.features.classroom.dto.ChallengeRoundDtos.QuestionView;
import com.syntaxtype.demo.features.classroom.dto.ChallengeRoundDtos.RoundSummary;
import com.syntaxtype.demo.features.classroom.dto.ChallengeRoundDtos.RoundView;
import com.syntaxtype.demo.features.classroom.dto.ChallengeRoundDtos.ShownQuestion;
import com.syntaxtype.demo.features.classroom.entity.ClassChallenge;
import com.syntaxtype.demo.features.classroom.entity.ClassChallengeAnswer;
import com.syntaxtype.demo.features.classroom.entity.ClassChallengeAttempt;
import com.syntaxtype.demo.features.classroom.entity.Classroom;
import com.syntaxtype.demo.features.classroom.repository.ClassChallengeAnswerRepository;
import com.syntaxtype.demo.features.classroom.repository.ClassChallengeAttemptRepository;
import com.syntaxtype.demo.features.classroom.repository.ClassChallengeRepository;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.CheckAnswerResponse;
import com.syntaxtype.demo.features.translation.entity.CheckedAnswer;
import com.syntaxtype.demo.features.translation.entity.CheckedAnswer.Result;
import com.syntaxtype.demo.features.translation.service.AnswerRecords;
import com.syntaxtype.demo.features.user.entity.Student;
import com.syntaxtype.demo.features.user.entity.User;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;

/**
 * Translation class challenges, checked on the server: the same show-and-check
 * flow as Translation Terminal (SRS T3.1), over the teacher's questions in the
 * teacher's order.
 *
 *   1. start: uses one of the student's attempts and hands over the questions
 *      without their answers. While a round is unfinished, starting again picks
 *      it up where it was left, at no extra attempt, so a reload or a dropped
 *      connection doesn't waste one, and quitting doesn't buy a fresh start.
 *   2. show: the game says which question is on screen, and the server notes
 *      the time. Showing it again gives the time left from the first show.
 *   3. check: the answer, judged against that question's solution and accepted
 *      answers, stored with the first wrong token, and answered with feedback.
 *      The last answer finishes the round, whose score and counts the server
 *      keeps as it goes.
 *
 * A round plays the questions as they were when it started, so a teacher's edit
 * can't change one in play. Show and check are safe to send again.
 */
@Service
@RequiredArgsConstructor
public class ClassChallengeRounds {

    /** Points for a right answer in time: this much, plus POINTS_PER_SECOND for each second left. */
    static final int POINTS_FOR_RIGHT = 50;
    static final int POINTS_PER_SECOND = 5;

    private final ClassChallengeService challenges;
    private final ClassChallengeRepository challengeRepository;
    private final ClassChallengeAttemptRepository attempts;
    private final ClassChallengeAnswerRepository answers;
    private final ClassroomService classroomService;
    private final Clock clock;

    /** The game's time for a question: 20 seconds, stretched for long answers so a teacher's long line is still winnable. */
    static int timeLimitSeconds(Map<String, Object> item) {
        String solution = (String) item.get("solution");
        return Math.max(20, 10 + (solution.length() + 1) / 2);
    }

    @Transactional
    public RoundView start(Long challengeId, User user) {
        Student student = classroomService.requireStudent(user);
        ClassChallenge challenge = challenges.requirePlayableForUpdate(challengeId, student);
        requireServerChecked(challenge);

        var open = attempts.findFirstByChallengeAndStudentAndCheckedOnServerTrueAndCompletedAtIsNullOrderByAttemptIdDesc(
                challenge, student);
        if (open.isPresent()) {
            return view(challenge, student, open.get(), true);
        }
        challenges.requireAttemptLeft(challenge, student);

        ClassChallengeAttempt attempt = new ClassChallengeAttempt();
        attempt.setChallenge(challenge);
        attempt.setStudent(student);
        attempt.setCheckedOnServer(true);
        attempt.setItemsJson(challenge.getItemsJson());
        attempt.setStartedAt(clock.instant());
        attempts.save(attempt);
        return view(challenge, student, attempt, false);
    }

    @Transactional
    public ShownQuestion show(Long challengeId, Long attemptId, int position, User user) {
        ClassChallengeAttempt attempt = ownRound(challengeId, attemptId, user);
        List<Map<String, Object>> items = itemsOf(attempt);
        if (position < 0 || position >= items.size()) {
            throw bad("This round has no question " + (position + 1) + ".");
        }
        List<ClassChallengeAnswer> shown = answers.findByAttemptOrderByPositionAsc(attempt);
        if (position < shown.size()) {
            return new ShownQuestion(position, millisLeft(shown.get(position)));
        }
        if (position > shown.size()) throw conflict("Show the questions in order.");
        if (!shown.isEmpty() && shown.get(shown.size() - 1).getCheckedAt() == null) {
            throw conflict("Answer the question on screen first.");
        }

        Map<String, Object> item = items.get(position);
        ClassChallengeAnswer answer = new ClassChallengeAnswer();
        answer.setAttempt(attempt);
        answer.setPosition(position);
        answer.setPrompt(AnswerRecords.clip((String) item.get("prompt"), 1000));
        answer.setTopic(AnswerRecords.clip((String) item.get("topic"), 64));
        answer.setDifficulty(AnswerRecords.clip((String) item.get("difficulty"), 32));
        answer.setTimeLimitSeconds(timeLimitSeconds(item));
        answer.setShownAt(clock.instant());
        answers.save(answer);
        return new ShownQuestion(position, millisLeft(answer));
    }

    @Transactional
    public CheckReply check(Long challengeId, Long attemptId, int position, CheckRequest request, User user) {
        ClassChallengeAttempt attempt = ownRound(challengeId, attemptId, user);
        ClassChallengeAnswer answer = answers.findByAttemptAndPosition(attempt, position)
                .orElseThrow(() -> conflict("Show the question before answering it."));
        if (answer.getCheckedAt() != null) return reply(attempt, answer);

        String typed = AnswerRecords.requireCheckable(request == null ? null : request.studentAnswer());
        Map<String, Object> item = itemsOf(attempt).get(position);
        AnswerRecords.record(answer, typed, ClassChallengeItems.acceptedAnswers(item),
                request != null && Boolean.TRUE.equals(request.timedOut()), answer.getTimeLimitSeconds(), clock.instant());
        answer.setPoints(pointsFor(answer));
        answers.save(answer);

        tally(attempt);
        return reply(attempt, answer);
    }

    /** One row per question shown, for the class owner (or an admin). */
    @Transactional(readOnly = true)
    public String answersCsv(Long classroomId, Long challengeId, User user) {
        Classroom classroom = classroomService.requireOwnedClassroom(classroomId, user);
        ClassChallenge challenge = challengeRepository.findById(challengeId)
                .filter(c -> c.getClassroom().getClassroomId().equals(classroom.getClassroomId()))
                .orElseThrow(ClassChallengeService::notFound);
        requireServerChecked(challenge);

        Map<Long, Integer> attemptNo = new HashMap<>();
        Map<Long, Integer> perStudent = new HashMap<>();
        for (ClassChallengeAttempt a : attempts.findByChallengeOrderByAttemptIdAsc(challenge)) {
            attemptNo.put(a.getAttemptId(), perStudent.merge(a.getStudent().getStudentId(), 1, Integer::sum));
        }

        StringBuilder csv = new StringBuilder("Name,Username,Attempt No,Attempt Started At,Attempt Finished,"
                + "Question No,Topic,Difficulty,Prompt,Shown At,Answered At,Time (ms),Time Limit (s),Result,Points,"
                + "Submitted Answer,Normalised Answer,Matched Answer,Wrong Token No,Found,Expected\n");
        for (ClassChallengeAnswer a : answers.findByChallenge(challenge)) {
            ClassChallengeAttempt round = a.getAttempt();
            Student s = round.getStudent();
            csv.append(CsvExport.cell(ClassChallengeService.displayName(s))).append(',')
                    .append(CsvExport.cell(ClassChallengeService.username(s))).append(',')
                    .append(attemptNo.getOrDefault(round.getAttemptId(), 0)).append(',')
                    .append(CsvExport.time(round.getStartedAt())).append(',')
                    .append(round.getCompletedAt() != null ? "yes" : "no").append(',')
                    .append(a.getPosition() + 1).append(',')
                    .append(CsvExport.cell(a.getTopic())).append(',')
                    .append(CsvExport.cell(a.getDifficulty())).append(',')
                    .append(CsvExport.cell(a.getPrompt())).append(',')
                    .append(CsvExport.time(a.getShownAt())).append(',')
                    .append(CsvExport.time(a.getCheckedAt())).append(',')
                    .append(a.getElapsedMs() == null ? "" : a.getElapsedMs().toString()).append(',')
                    .append(a.getTimeLimitSeconds()).append(',')
                    .append(resultLabel(a.getResult())).append(',')
                    .append(a.getPoints() == null ? "" : a.getPoints().toString()).append(',')
                    .append(CsvExport.cell(a.getSubmittedAnswer())).append(',')
                    .append(CsvExport.cell(a.getNormalisedAnswer())).append(',')
                    .append(matchedLabel(a.getMatchedAnswer())).append(',')
                    .append(a.getMismatchIndex() == null ? "" : Integer.toString(a.getMismatchIndex() + 1)).append(',')
                    .append(CsvExport.cell(a.getMismatchFound())).append(',')
                    .append(CsvExport.cell(a.getMismatchExpected())).append('\n');
        }
        return csv.toString();
    }

    // ── The round's own counts ───────────────────────────────────────────

    // Kept up to date after every answer, so the teacher's results show an
    // unfinished round as far as it got. The last answer finishes it.
    private void tally(ClassChallengeAttempt attempt) {
        List<ClassChallengeAnswer> done = answers.findByAttemptOrderByPositionAsc(attempt).stream()
                .filter(a -> a.getCheckedAt() != null)
                .toList();
        int correct = (int) done.stream().filter(a -> a.getResult() == Result.CORRECT).count();
        long ms = done.stream()
                .mapToLong(a -> Math.min(a.getElapsedMs(), a.getTimeLimitSeconds() * 1000L))
                .sum();
        attempt.setScore(done.stream().mapToInt(a -> a.getPoints() == null ? 0 : a.getPoints()).sum());
        attempt.setCorrectCount(correct);
        attempt.setTotalCount(done.size());
        attempt.setAccuracy(done.isEmpty() ? 0 : (int) Math.round(correct * 100.0 / done.size()));
        attempt.setDurationSeconds((int) Math.round(ms / 1000.0));
        if (done.size() == itemsOf(attempt).size()) {
            Instant now = clock.instant();
            attempt.setCompletedAt(now);
            // In the server's zone, like the submittedAt of every other attempt.
            attempt.setSubmittedAt(LocalDateTime.ofInstant(now, ZoneId.systemDefault()));
        }
        attempts.save(attempt);
    }

    private static int pointsFor(ClassChallengeAnswer answer) {
        if (answer.getResult() != Result.CORRECT) return 0;
        long leftMs = Math.max(0, answer.getTimeLimitSeconds() * 1000L - answer.getElapsedMs());
        return POINTS_FOR_RIGHT + (int) Math.round(leftMs * POINTS_PER_SECOND / 1000.0);
    }

    private long millisLeft(ClassChallengeAnswer answer) {
        if (answer.getCheckedAt() != null) return 0;
        long elapsed = Duration.between(answer.getShownAt(), clock.instant()).toMillis();
        return Math.max(0, answer.getTimeLimitSeconds() * 1000L - elapsed);
    }

    // ── Views ────────────────────────────────────────────────────────────

    private RoundView view(ClassChallenge challenge, Student student, ClassChallengeAttempt attempt, boolean resumed) {
        List<Map<String, Object>> items = itemsOf(attempt);
        List<QuestionView> questions = IntStream.range(0, items.size())
                .mapToObj(i -> new QuestionView(i, (String) items.get(i).get("prompt"), (String) items.get(i).get("topic"),
                        (String) items.get(i).get("difficulty"), timeLimitSeconds(items.get(i))))
                .toList();
        List<AnsweredView> answered = answers.findByAttemptOrderByPositionAsc(attempt).stream()
                .filter(a -> a.getCheckedAt() != null)
                .map(a -> new AnsweredView(a.getPosition(), a.getResult() == Result.CORRECT,
                        a.getResult() == Result.TIMED_OUT, a.getPoints() == null ? 0 : a.getPoints()))
                .toList();
        long used = attempts.countByChallengeAndStudent(challenge, student);
        return new RoundView(attempt.getAttemptId(), challenge.getChallengeId(), resumed, questions, answered,
                attempt.getScore(), used, ClassChallengeService.attemptsRemaining(challenge, used));
    }

    private CheckReply reply(ClassChallengeAttempt attempt, ClassChallengeAnswer answer) {
        CheckAnswerResponse r = AnswerRecords.reply(answer, true);
        boolean finished = attempt.getCompletedAt() != null;
        RoundSummary summary = null;
        if (finished) {
            long used = attempts.countByChallengeAndStudent(attempt.getChallenge(), attempt.getStudent());
            summary = new RoundSummary(attempt.getScore(), attempt.getCorrectCount(), attempt.getTotalCount(),
                    attempt.getAccuracy(), attempt.getDurationSeconds(), used,
                    ClassChallengeService.attemptsRemaining(attempt.getChallenge(), used));
        }
        return new CheckReply(r.isCorrect(), r.timedOut(), r.feedbackText(), r.mismatchedTokens(),
                answer.getPoints() == null ? 0 : answer.getPoints(), finished, summary);
    }

    // ── Rules ────────────────────────────────────────────────────────────

    // The student's own server-checked round of a challenge they may still play.
    // Hiding the challenge or leaving the class closes it, as it does the challenge.
    private ClassChallengeAttempt ownRound(Long challengeId, Long attemptId, User user) {
        Student student = classroomService.requireStudent(user);
        ClassChallenge challenge = challenges.requirePlayable(challengeId, student);
        ClassChallengeAttempt attempt = attempts.findRoundForUpdate(attemptId, challenge, student)
                .filter(a -> Boolean.TRUE.equals(a.getCheckedOnServer()))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Round not found."));
        return attempt;
    }

    private List<Map<String, Object>> itemsOf(ClassChallengeAttempt attempt) {
        return challenges.readItems(attempt.getItemsJson());
    }

    private static void requireServerChecked(ClassChallenge challenge) {
        if (challenge.getGame() != ContentGame.TRANSLATION) {
            throw bad("Only Translation challenges are checked on the server.");
        }
    }

    private static String resultLabel(CheckedAnswer.Result result) {
        if (result == null) return "not answered";
        return switch (result) {
            case CORRECT -> "correct";
            case WRONG -> "wrong";
            case TIMED_OUT -> "timed out";
        };
    }

    private static String matchedLabel(Integer matched) {
        if (matched == null) return "";
        return matched == 0 ? "solution" : "accepted answer " + matched;
    }

    private static ResponseStatusException bad(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }

    private static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }
}
