package com.syntaxtype.demo.features.translation.service;

import com.syntaxtype.demo.core.enums.Category;
import com.syntaxtype.demo.features.lesson.entity.Score;
import com.syntaxtype.demo.features.lesson.service.StudySessionRules;
import com.syntaxtype.demo.features.statistics.dto.ScoreSubmissionRequest;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.CheckAnswerRequest;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.CheckAnswerResponse;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.MismatchedToken;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.PromptView;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.RoundView;
import com.syntaxtype.demo.features.translation.dto.TranslationDtos.ShownPrompt;
import com.syntaxtype.demo.features.translation.entity.TranslationAttempt;
import com.syntaxtype.demo.features.translation.entity.TranslationAttemptItem;
import com.syntaxtype.demo.features.translation.entity.TranslationAttemptItem.Result;
import com.syntaxtype.demo.features.translation.repository.TranslationAttemptItemRepository;
import com.syntaxtype.demo.features.translation.repository.TranslationAttemptRepository;
import com.syntaxtype.demo.features.translation.service.TranslationBank.Prompt;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Translation Terminal rounds, played against the server (SRS T3.1, SDD 3.1.4):
 *
 *   1. start: a round in a mode, with the prompts to play and no answers.
 *   2. show: the game says which prompt it is putting on screen, and the
 *      server notes the time (step 3).
 *   3. check: the answer for that prompt, judged against that prompt only
 *      (steps 4 to 6), and stored (step 8).
 *   4. The session is saved through POST /api/scores/CODE_CHALLENGES with the
 *      round's id, and its counts and time come from the checked answers
 *      (step 9).
 *
 * Show and check are safe to send again: a repeat gets the first reply and
 * changes nothing, so the game can retry after a dropped connection, and a
 * student can't answer a prompt twice to fish for the right answer.
 */
@Service
public class TranslationRounds {

    public static final int TIME_LIMIT_SECONDS = 20;

    /** Allowance for the network on top of the time limit, since the server times from when the show request arrived. */
    static final Duration NETWORK_GRACE = Duration.ofSeconds(5);

    /** More than any round reaches: the built-in enemies fall to about 41 prompts at most. */
    public static final int MAX_PROMPTS_PER_ROUND = 500;

    static final int MAX_ITEM_ID_LENGTH = 64;

    private static final Duration TIME_LIMIT = Duration.ofSeconds(TIME_LIMIT_SECONDS);
    private static final String ID_SEPARATOR = "\n";

    private final TranslationBank bank;
    private final TranslationAttemptRepository attempts;
    private final TranslationAttemptItemRepository items;
    private final UserRepository users;
    private final StudySessionRules rules;
    private final Clock clock;

    public TranslationRounds(TranslationBank bank, TranslationAttemptRepository attempts,
                             TranslationAttemptItemRepository items, UserRepository users,
                             StudySessionRules rules, Clock clock) {
        this.bank = bank;
        this.attempts = attempts;
        this.items = items;
        this.users = users;
        this.rules = rules;
        this.clock = clock;
    }

    /**
     * A new round. Refused with a 409 when the study order wouldn't let the
     * student save it, so nobody plays a whole test only to be turned away.
     */
    @Transactional
    public RoundView start(User player, String modeText) {
        StudySessionRules.Mode mode = StudySessionRules.parseMode(modeText);
        rules.checkCanStart(player, Category.CODE_CHALLENGES, mode);
        TranslationBank.Banks banks = bank.current();

        TranslationAttempt attempt = new TranslationAttempt();
        attempt.setUser(users.getReferenceById(player.getUserId()));
        attempt.setMode(mode.name());
        attempt.setBankSource(banks.source().name());
        attempt.setStartedAt(clock.instant());

        List<Prompt> prompts;
        if (mode == StudySessionRules.Mode.PRACTICE) {
            prompts = banks.practice();
        } else {
            List<Prompt> set = TranslationBank.testSet(banks.test());
            attempt.setTestSet(TranslationBank.testSetLabel(set));
            attempt.setTestItemIds(String.join(ID_SEPARATOR, set.stream().map(Prompt::id).toList()));
            prompts = new ArrayList<>(set);
            prompts.sort((a, b) -> TestSets.compareIds(a.id(), b.id()));
        }
        attempts.save(attempt);
        return new RoundView(attempt.getId(), mode.name(), attempt.getTestSet(), TIME_LIMIT_SECONDS,
                prompts.stream().map(TranslationRounds::view).toList());
    }

    /** Notes that the prompt at this position is on screen now. Positions run from 0, in order. */
    @Transactional
    public ShownPrompt show(User player, long attemptId, int position, String itemId) {
        TranslationAttempt attempt = ownOpenRound(player, attemptId);
        requireItemId(itemId);
        boolean test = isTest(attempt);
        int limit = test ? testItemIds(attempt).size() : MAX_PROMPTS_PER_ROUND;
        if (position < 0 || position >= limit) {
            throw bad("This round has no prompt " + (position + 1) + ".");
        }

        List<TranslationAttemptItem> shown = items.findByAttemptOrderByPositionAsc(attempt);
        if (position < shown.size()) {
            if (shown.get(position).getItemId().equals(itemId)) return new ShownPrompt(position, itemId);
            throw conflict("Prompt " + (position + 1) + " of this round is a different prompt.");
        }
        if (position > shown.size()) throw conflict("Show the prompts in order.");
        if (!shown.isEmpty() && shown.get(shown.size() - 1).getCheckedAt() == null) {
            throw conflict("Answer the prompt on screen first.");
        }
        if (test) {
            if (!testItemIds(attempt).contains(itemId)) throw bad("That prompt isn't in this test.");
            if (shown.stream().anyMatch(i -> i.getItemId().equals(itemId))) {
                throw conflict("That prompt was already shown in this test.");
            }
        }
        Prompt prompt = bank.find(source(attempt), test, itemId).orElseThrow(TranslationRounds::gone);

        TranslationAttemptItem item = new TranslationAttemptItem();
        item.setAttempt(attempt);
        item.setPosition(position);
        item.setItemId(itemId);
        item.setTopic(clip(prompt.topic(), 64));
        item.setDifficulty(clip(prompt.difficulty(), 32));
        item.setPrompt(clip(prompt.prompt(), 1000));
        item.setShownAt(clock.instant());
        items.save(item);
        return new ShownPrompt(position, itemId);
    }

    /**
     * Checks the answer to the prompt at this position. An answer after the
     * time limit, or one the game sends when its timer ran out, is recorded as
     * timed out and counts as wrong.
     */
    @Transactional
    public CheckAnswerResponse check(User player, long attemptId, int position, CheckAnswerRequest request) {
        TranslationAttempt attempt = ownOpenRound(player, attemptId);
        String itemId = request == null ? null : request.itemId();
        requireItemId(itemId);
        TranslationAttemptItem item = items.findByAttemptAndPosition(attempt, position)
                .orElseThrow(() -> conflict("Show the prompt before answering it."));
        if (!item.getItemId().equals(itemId)) {
            throw conflict("This answer is for a different prompt than the one on screen.");
        }
        boolean practice = isPractice(attempt);
        if (item.getCheckedAt() != null) return reply(item, practice);

        String answer = request.studentAnswer() == null ? "" : request.studentAnswer();
        if (answer.length() > AnswerCheck.MAX_ANSWER_LENGTH) {
            throw bad("An answer can be at most " + AnswerCheck.MAX_ANSWER_LENGTH + " characters.");
        }
        Prompt prompt = bank.find(source(attempt), isTest(attempt), itemId).orElseThrow(TranslationRounds::gone);

        Instant now = clock.instant();
        Duration elapsed = Duration.between(item.getShownAt(), now);
        boolean timedOut = Boolean.TRUE.equals(request.timedOut())
                || elapsed.compareTo(TIME_LIMIT.plus(NETWORK_GRACE)) > 0;
        AnswerCheck.Result check = AnswerCheck.check(answer, prompt.acceptedAnswers());

        item.setCheckedAt(now);
        item.setSubmittedAnswer(answer);
        item.setNormalisedAnswer(clip(check.normalisedAnswer(), 2000));
        item.setElapsedMs((int) Math.min(Integer.MAX_VALUE, Math.max(0, elapsed.toMillis())));
        item.setResult(timedOut ? Result.TIMED_OUT : check.correct() ? Result.CORRECT : Result.WRONG);
        item.setMatchedAnswer(check.matchedAnswer());
        AnswerCheck.Mismatch m = check.mismatch();
        if (m != null) {
            item.setMismatchIndex(m.index());
            item.setMismatchStart(m.start());
            item.setMismatchEnd(m.end());
            item.setMismatchFound(m.found());
            item.setMismatchExpected(m.expected());
        }
        item.setFeedbackText(feedbackText(timedOut, check));
        items.save(item);
        return reply(item, practice);
    }

    /**
     * For POST /api/scores/CODE_CHALLENGES with a translationAttemptId: puts the
     * round's own counts, time, accuracy and test set into the submission in
     * place of the ones the game sent (SRS T3.1 step 9), and returns the round
     * for link() once the session is saved. The caller holds the account's row
     * lock, as for every score.
     */
    @Transactional
    public TranslationAttempt applyToSubmission(User player, ScoreSubmissionRequest request) {
        TranslationAttempt attempt = attempts.findOwnedForUpdate(request.getTranslationAttemptId(), player.getUserId())
                .orElseThrow(() -> bad("That Translation round wasn't found."));
        if (attempt.getScore() != null) throw conflict("That Translation round is already saved.");
        if (request.getModeType() == null
                || !attempt.getMode().equals(StudySessionRules.parseMode(request.getModeType()).name())) {
            throw bad("That round was played as " + attempt.getMode() + ".");
        }

        List<TranslationAttemptItem> shown = items.findByAttemptOrderByPositionAsc(attempt);
        if (shown.isEmpty()) throw bad("That round has no answers yet.");
        if (shown.stream().anyMatch(i -> i.getCheckedAt() == null)) {
            throw bad("That round still has a prompt waiting for its answer.");
        }
        if (isTest(attempt) && shown.size() != testItemIds(attempt).size()) {
            throw bad("That test isn't finished: " + shown.size() + " of "
                    + testItemIds(attempt).size() + " prompts answered.");
        }

        int total = shown.size();
        int correct = (int) shown.stream().filter(i -> i.getResult() == Result.CORRECT).count();
        long ms = shown.stream().mapToLong(i -> Math.min(i.getElapsedMs(), TIME_LIMIT.toMillis())).sum();
        request.setCorrectCount(correct);
        request.setErrorCount(total - correct);
        request.setTotalCount(total);
        request.setTimeSpent((int) Math.max(1, Math.round(ms / 1000.0)));
        request.setAccuracy((int) Math.round(correct * 100.0 / total));
        request.setTestSet(attempt.getTestSet());
        return attempt;
    }

    @Transactional
    public void link(TranslationAttempt attempt, Score session) {
        attempt.setScore(session);
        attempt.setCompletedAt(clock.instant());
        attempts.save(attempt);
    }

    private static CheckAnswerResponse reply(TranslationAttemptItem item, boolean practice) {
        boolean correct = item.getResult() == Result.CORRECT;
        boolean timedOut = item.getResult() == Result.TIMED_OUT;
        if (!practice || correct) return new CheckAnswerResponse(correct, timedOut, null, List.of());
        List<MismatchedToken> tokens = item.getMismatchIndex() == null ? List.of() : List.of(new MismatchedToken(
                item.getMismatchIndex(), item.getMismatchStart(), item.getMismatchEnd(),
                item.getMismatchFound(), item.getMismatchExpected()));
        return new CheckAnswerResponse(false, timedOut, item.getFeedbackText(), tokens);
    }

    private static String feedbackText(boolean timedOut, AnswerCheck.Result check) {
        if (!timedOut) return check.correct() ? null : check.mismatch().feedbackText();
        if (check.correct()) {
            return "Time's up: your answer was right, but it came after the " + TIME_LIMIT_SECONDS + " seconds.";
        }
        return "Time's up. " + check.mismatch().feedbackText();
    }

    private TranslationAttempt ownOpenRound(User player, long attemptId) {
        TranslationAttempt attempt = attempts.findOwnedForUpdate(attemptId, player.getUserId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Translation round not found."));
        if (attempt.getScore() != null) throw conflict("This round is already saved.");
        return attempt;
    }

    private static PromptView view(Prompt p) {
        return new PromptView(p.id(), p.prompt(), p.topic(), p.difficulty(), p.damage());
    }

    private static boolean isPractice(TranslationAttempt attempt) {
        return StudySessionRules.Mode.PRACTICE.name().equals(attempt.getMode());
    }

    private static boolean isTest(TranslationAttempt attempt) {
        return !isPractice(attempt);
    }

    private static List<String> testItemIds(TranslationAttempt attempt) {
        String ids = attempt.getTestItemIds();
        return ids == null || ids.isEmpty() ? List.of() : Arrays.asList(ids.split(ID_SEPARATOR));
    }

    private static TranslationBank.Source source(TranslationAttempt attempt) {
        return TranslationBank.Source.valueOf(attempt.getBankSource());
    }

    private static void requireItemId(String itemId) {
        if (itemId == null || itemId.isBlank() || itemId.length() > MAX_ITEM_ID_LENGTH) {
            throw bad("Say which prompt this is for.");
        }
    }

    private static String clip(String text, int max) {
        return text == null || text.length() <= max ? text : text.substring(0, max);
    }

    private static ResponseStatusException gone() {
        return conflict("This prompt has been changed or removed. Start a new round.");
    }

    private static ResponseStatusException bad(String reason) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, reason);
    }

    private static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }
}
