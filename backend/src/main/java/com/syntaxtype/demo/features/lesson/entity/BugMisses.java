package com.syntaxtype.demo.features.lesson.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

import java.util.Map;

/**
 * Bugs a Bug Smasher session let fall without fixing them, by error category
 * (SRS v3.0 T1.1 "error-category recording", T6.2 item 7).
 *
 * The categories are the tags on the Bug Smasher banks' buggy lines; a
 * misspelled keyword is an incorrect keyword. A bug with any other tag, such
 * as free text from the Content Manager, counts as "other", so the categories
 * always add up to every bug missed. Missed plain words and lines are errors
 * too, but have no bug category, so the sum can be below errorCount.
 *
 * Null on every other game's rows: "not recorded", which 0 would misstate.
 */
@Embeddable
public class BugMisses {

    /** Upper bound on one count, far above any real session. */
    static final int MAX_COUNT = 10_000;

    @Column(name = "bug_misses_missing_terminator")
    private Integer missingTerminator;

    @Column(name = "bug_misses_mismatched_delimiter")
    private Integer mismatchedDelimiter;

    @Column(name = "bug_misses_incorrect_keyword")
    private Integer incorrectKeyword;

    @Column(name = "bug_misses_malformed_declaration")
    private Integer malformedDeclaration;

    @Column(name = "bug_misses_wrong_operator")
    private Integer wrongOperator;

    @Column(name = "bug_misses_other")
    private Integer other;

    public BugMisses() {
    }

    /**
     * Builds the counts from the game's map, keyed by the banks' category tags
     * ("missing-terminator", ...). Null when the game sent no map: nothing was
     * recorded, which is not the same as nothing missed. Negative counts become
     * 0, and keys outside the vocabulary count as "other".
     */
    public static BugMisses from(Map<String, Integer> byCategory) {
        if (byCategory == null) return null;
        long terminator = 0, delimiter = 0, keyword = 0, declaration = 0, operator = 0, rest = 0;
        for (Map.Entry<String, Integer> e : byCategory.entrySet()) {
            long n = bounded(e.getValue());
            String key = e.getKey() == null ? "" : e.getKey();
            switch (key) {
                case "missing-terminator" -> terminator += n;
                case "mismatched-delimiter" -> delimiter += n;
                case "incorrect-keyword" -> keyword += n;
                case "malformed-declaration" -> declaration += n;
                case "wrong-operator" -> operator += n;
                default -> rest += n;
            }
        }
        BugMisses m = new BugMisses();
        m.missingTerminator = capped(terminator);
        m.mismatchedDelimiter = capped(delimiter);
        m.incorrectKeyword = capped(keyword);
        m.malformedDeclaration = capped(declaration);
        m.wrongOperator = capped(operator);
        m.other = capped(rest);
        return m;
    }

    private static long bounded(Integer n) {
        return n == null ? 0 : Math.max(0, Math.min(MAX_COUNT, n));
    }

    private static int capped(long n) {
        return (int) Math.min(MAX_COUNT, n);
    }

    public Integer getMissingTerminator() {
        return missingTerminator;
    }

    public Integer getMismatchedDelimiter() {
        return mismatchedDelimiter;
    }

    public Integer getIncorrectKeyword() {
        return incorrectKeyword;
    }

    public Integer getMalformedDeclaration() {
        return malformedDeclaration;
    }

    public Integer getWrongOperator() {
        return wrongOperator;
    }

    public Integer getOther() {
        return other;
    }
}
