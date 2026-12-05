package com.syntaxtype.demo.features.translation.service;

import java.util.ArrayList;
import java.util.List;

/**
 * Splits C code into tokens for Translation Terminal's answer check (SRS T3.1
 * step 5): whitespace and comments only separate tokens, so "int x=1;" and
 * "int x = 1;" give the same tokens.
 *
 * A port of tokenize() in the frontend's shared/utils/codeCompare.js, which
 * judged answers in the browser before the check moved here. It keeps that
 * function's behaviour token for token (CTokensTest compares the two), so
 * moving the check changes where answers are judged, not how. Each token also
 * keeps where it sits in the answer, for the feedback to point at.
 */
public final class CTokens {

    /** One token, and its place in the source: start inclusive, end exclusive, in UTF-16 units like JavaScript. */
    public record Token(String text, int start, int end) {
    }

    private static final String[] MULTI_CHAR_OPS = {
            "<<=", ">>=", "...",
            "==", "!=", "<=", ">=",
            "&&", "||",
            "<<", ">>",
            "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=",
            "++", "--",
            "->",
    };

    private CTokens() {
    }

    public static List<Token> tokenize(String src) {
        List<Token> tokens = new ArrayList<>();
        if (src == null) return tokens;
        int n = src.length();
        int i = 0;
        while (i < n) {
            char ch = src.charAt(i);

            if (isJsWhitespace(ch)) {
                i++;
                continue;
            }
            if (ch == '/' && i + 1 < n && src.charAt(i + 1) == '/') {
                while (i < n && src.charAt(i) != '\n') i++;
                continue;
            }
            if (ch == '/' && i + 1 < n && src.charAt(i + 1) == '*') {
                i += 2;
                while (i < n && !(src.charAt(i) == '*' && i + 1 < n && src.charAt(i + 1) == '/')) i++;
                i += 2;
                continue;
            }
            if (ch == '"' || ch == '\'') {
                int j = i + 1;
                while (j < n && src.charAt(j) != ch) {
                    j += src.charAt(j) == '\\' ? 2 : 1;
                }
                int end = Math.min(j + 1, n);
                tokens.add(new Token(src.substring(i, end), i, end));
                i = j + 1;
                continue;
            }
            if (isWordStart(ch)) {
                int j = i + 1;
                while (j < n && isWordPart(src.charAt(j))) j++;
                tokens.add(new Token(src.substring(i, j), i, j));
                i = j;
                continue;
            }
            String op = operatorAt(src, i);
            int end = i + (op != null ? op.length() : 1);
            tokens.add(new Token(src.substring(i, end), i, end));
            i = end;
        }
        return tokens;
    }

    public static List<String> texts(List<Token> tokens) {
        return tokens.stream().map(Token::text).toList();
    }

    private static String operatorAt(String src, int i) {
        for (String op : MULTI_CHAR_OPS) {
            if (src.startsWith(op, i)) return op;
        }
        return null;
    }

    // JavaScript's /[A-Za-z_0-9#]/ and /[A-Za-z_0-9.]/.
    private static boolean isWordStart(char c) {
        return isAsciiWordChar(c) || c == '#';
    }

    private static boolean isWordPart(char c) {
        return isAsciiWordChar(c) || c == '.';
    }

    private static boolean isAsciiWordChar(char c) {
        return (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '_';
    }

    // JavaScript's /\s/, which is not Character.isWhitespace: it includes the
    // no-break spaces and the byte order mark, and leaves out U+001C to U+001F.
    static boolean isJsWhitespace(char c) {
        return switch (c) {
            case '\t', '\n', '\u000B', '\f', '\r', ' ',
                 '\u00A0', '\u1680', '\u2028', '\u2029', '\u202F', '\u205F', '\u3000', '\uFEFF' -> true;
            default -> c >= '\u2000' && c <= '\u200A';
        };
    }
}
