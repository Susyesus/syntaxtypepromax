package com.syntaxtype.demo.features.lesson.entity;

import com.fasterxml.jackson.annotation.JsonIgnore;
import com.syntaxtype.demo.features.user.entity.User;
import jakarta.persistence.*;
import java.time.LocalDateTime;

@Entity
@Table(name = "scores")
public class Score {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    private int score;
    private int timeInSeconds;

    private String challengeType;
    private double wpm;

    // Measurement fields (added for objective tracking).
    // accuracy: 0-100 percentage for this session. Syntax Sniper's is keystroke
    //   accuracy, right keys over all keys; rows saved before December 2026
    //   held the share of drills cleared.
    // modeType: PRE_TEST / PRACTICE / POST_TEST (null for non-assessment plays)
    //   — lets faculty compute pre-test → post-test improvement per game.
    // correctCount/totalCount/errorCount: units right, right + wrong, and wrong,
    //   in one unit per game: keystrokes (Syntax Sniper), prompts (Translation
    //   Terminal), falling items (Falling Code). Rows saved before December 2026
    //   used other units, e.g. Syntax Sniper's correct/total counted drills.
    // columnDefinition gives a DB default so ddl-auto=update can ADD these
    // columns to the existing (non-empty) scores table without failing on the
    // NOT NULL constraint — existing rows backfill to 0.
    @Column(columnDefinition = "integer default 0 not null")
    private int accuracy;
    private String modeType;
    @Column(columnDefinition = "integer default 0 not null")
    private int correctCount;
    @Column(columnDefinition = "integer default 0 not null")
    private int totalCount;
    @Column(columnDefinition = "integer default 0 not null")
    private int errorCount;

    // Label of the fixed Pre-Test/Post-Test question set this session played,
    // e.g. "sniper-1a2b3c4d". Null for Practice, and for sessions played before
    // the sets were fixed, which is what tells those cohorts apart.
    @Column(length = 64)
    private String testSet;

    // Bug Smasher only: missed bugs by error category. Nullable columns, so
    // ddl-auto=update can add them to the existing table.
    @Embedded
    private BugMisses bugMisses;

    // This session's number among the student's sessions of the same mode in
    // the same game, counted when it was saved: Practice 1, 2, 3 and so on.
    // Null for plays without a mode, and for rows saved before December 2026,
    // which sessions.csv numbers from the rows instead. See StudySessionRules.
    private Integer sessionNo;

    // Syntax Sniper only (SDD 3.1.3): keystrokes per minute and milliseconds
    // per blank over the whole session, worked out by the server from the
    // drill rows (SniperMetrics). Null when the drills don't carry blanks and
    // hits, as on rows saved before December 2026.
    private Double kpm;
    private Integer timePerBlankMs;

    // Syntax Sniper Practice only: the tier, 1 to 4, whose drills this round
    // played (SRS T2.2). Null for every other session. See SniperTiers.
    private Integer tier;

    // How many times the typing input lost focus while the round was running
    // (SRS 3.4 Reliability, Keystroke Capture; SDD 10.3). Sent by Falling Code
    // since December 2026; null for every other session and for older rows.
    private Integer focusLosses;

    // The id the browser gave this submission, so a retried request saves the
    // session once. Not part of the score, so it never goes out in the JSON.
    @Column(length = 64)
    @JsonIgnore
    private String submissionId;

    private LocalDateTime submittedAt = LocalDateTime.now();

    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "user_id")
    @JsonIgnore
    private User user;

    // No-args constructor
    public Score() {
    }

    // All-args constructor (excluding id because it's auto-generated)
    public Score(int score, int timeInSeconds, String challengeType, double wpm, LocalDateTime submittedAt) {
        this.score = score;
        this.timeInSeconds = timeInSeconds;
        this.challengeType = challengeType;
        this.wpm = wpm;
        this.submittedAt = submittedAt;
    }

    // Getters and Setters
    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public int getScore() {
        return score;
    }

    public void setScore(int score) {
        this.score = score;
    }

    public int getTimeInSeconds() {
        return timeInSeconds;
    }

    public void setTimeInSeconds(int timeInSeconds) {
        this.timeInSeconds = timeInSeconds;
    }

    public String getChallengeType() {
        return challengeType;
    }

    public void setChallengeType(String challengeType) {
        this.challengeType = challengeType;
    }

    public double getWpm() {
        return wpm;
    }

    public void setWpm(double wpm) {
        this.wpm = wpm;
    }

    public int getAccuracy() {
        return accuracy;
    }

    public void setAccuracy(int accuracy) {
        this.accuracy = accuracy;
    }

    public String getModeType() {
        return modeType;
    }

    public void setModeType(String modeType) {
        this.modeType = modeType;
    }

    public int getCorrectCount() {
        return correctCount;
    }

    public void setCorrectCount(int correctCount) {
        this.correctCount = correctCount;
    }

    public int getTotalCount() {
        return totalCount;
    }

    public void setTotalCount(int totalCount) {
        this.totalCount = totalCount;
    }

    public int getErrorCount() {
        return errorCount;
    }

    public void setErrorCount(int errorCount) {
        this.errorCount = errorCount;
    }

    public String getTestSet() {
        return testSet;
    }

    public void setTestSet(String testSet) {
        this.testSet = testSet;
    }

    public BugMisses getBugMisses() {
        return bugMisses;
    }

    public void setBugMisses(BugMisses bugMisses) {
        this.bugMisses = bugMisses;
    }

    public Integer getSessionNo() {
        return sessionNo;
    }

    public void setSessionNo(Integer sessionNo) {
        this.sessionNo = sessionNo;
    }

    public Double getKpm() {
        return kpm;
    }

    public void setKpm(Double kpm) {
        this.kpm = kpm;
    }

    public Integer getTimePerBlankMs() {
        return timePerBlankMs;
    }

    public void setTimePerBlankMs(Integer timePerBlankMs) {
        this.timePerBlankMs = timePerBlankMs;
    }

    public Integer getTier() {
        return tier;
    }

    public void setTier(Integer tier) {
        this.tier = tier;
    }

    public Integer getFocusLosses() {
        return focusLosses;
    }

    public void setFocusLosses(Integer focusLosses) {
        this.focusLosses = focusLosses;
    }

    public String getSubmissionId() {
        return submissionId;
    }

    public void setSubmissionId(String submissionId) {
        this.submissionId = submissionId;
    }

    public LocalDateTime getSubmittedAt() {
        return submittedAt;
    }

    public void setSubmittedAt(LocalDateTime submittedAt) {
        this.submittedAt = submittedAt;
    }

    public User getUser() {
        return user;
    }

    public void setUser(User user) {
        this.user = user;
    }

    // toString (excluding submittedAt)
    @Override
    public String toString() {
        return "Score{" +
                "id=" + id +
                ", score=" + score +
                ", timeInSeconds=" + timeInSeconds +
                ", challengeType='" + challengeType + '\'' +
                ", wpm=" + wpm +
                '}';
    }
}
