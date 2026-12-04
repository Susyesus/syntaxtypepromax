package com.syntaxtype.demo.features.lesson.entity;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;

import java.util.Map;

/**
 * Wrong keys on one Syntax Sniper drill, by the token the blank expected
 * (SRS T2.1 "error distribution by token type", SDD 3.1.3).
 *
 * The keys are the drill rows' error categories: "missing-semicolon",
 * "missing-comma", "missing-brace", "missing-parenthesis". A blank that
 * expected any other character, such as "=" or ":", counts as "other", so the
 * five counts always add up to the drill's misses.
 *
 * Null on rows saved before December 2026 and on other games' drills: "not
 * recorded", which 0 would misstate.
 */
@Embeddable
public class TokenMisses {

    /** Upper bound on one count, far above any real drill. */
    static final int MAX_COUNT = 10_000;

    @Column(name = "token_misses_semicolon")
    private Integer semicolon;

    @Column(name = "token_misses_comma")
    private Integer comma;

    @Column(name = "token_misses_brace")
    private Integer brace;

    @Column(name = "token_misses_parenthesis")
    private Integer parenthesis;

    @Column(name = "token_misses_other")
    private Integer other;

    public TokenMisses() {
    }

    /**
     * Builds the counts from the game's map. Null when the game sent no map.
     * Negative counts become 0, and keys outside the vocabulary count as "other".
     */
    public static TokenMisses from(Map<String, Integer> byToken) {
        if (byToken == null) return null;
        long semicolon = 0, comma = 0, brace = 0, parenthesis = 0, rest = 0;
        for (Map.Entry<String, Integer> e : byToken.entrySet()) {
            long n = bounded(e.getValue());
            String key = e.getKey() == null ? "" : e.getKey();
            switch (key) {
                case "missing-semicolon" -> semicolon += n;
                case "missing-comma" -> comma += n;
                case "missing-brace" -> brace += n;
                case "missing-parenthesis" -> parenthesis += n;
                default -> rest += n;
            }
        }
        TokenMisses m = new TokenMisses();
        m.semicolon = capped(semicolon);
        m.comma = capped(comma);
        m.brace = capped(brace);
        m.parenthesis = capped(parenthesis);
        m.other = capped(rest);
        return m;
    }

    private static long bounded(Integer n) {
        return n == null ? 0 : Math.max(0, Math.min(MAX_COUNT, n));
    }

    private static int capped(long n) {
        return (int) Math.min(MAX_COUNT, n);
    }

    public Integer getSemicolon() {
        return semicolon;
    }

    public Integer getComma() {
        return comma;
    }

    public Integer getBrace() {
        return brace;
    }

    public Integer getParenthesis() {
        return parenthesis;
    }

    public Integer getOther() {
        return other;
    }
}
