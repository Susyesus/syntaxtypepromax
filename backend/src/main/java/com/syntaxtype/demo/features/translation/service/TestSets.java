package com.syntaxtype.demo.features.translation.service;

import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.function.Function;

/**
 * The fixed Pre-Test / Post-Test set and its label, worked out the way the
 * frontend's shared/assessment/testSets.js does (SRS v3.0 T6.1).
 *
 * Translation Terminal's set used to be picked in the browser. It is picked
 * here now, because only the server holds the answers its label is made from.
 * The two must agree item for item and label for label, or one test set would
 * show up under two labels in the exports, so TestSetsTest checks this port
 * against outputs of the JavaScript.
 */
public final class TestSets {

    private TestSets() {
    }

    /**
     * pickTestSet: perTopic items from each topic, following plan (a list of
     * difficulties) where the bank allows and topping up from the topic's other
     * items where it doesn't, then from the rest of the bank up to size. Items
     * are taken in id order, so the set depends only on the bank's content.
     */
    public static <T> List<T> pick(List<T> bank, Function<T, String> id, Function<T, String> topic,
                                   Function<T, String> difficulty, List<String> topics, int perTopic,
                                   List<String> plan) {
        List<T> sorted = new ArrayList<>(bank);
        sorted.sort(Comparator.comparing(id, TestSets::compareIds));
        boolean[] used = new boolean[sorted.size()];
        List<T> picked = new ArrayList<>();

        for (String t : topics) {
            int count = 0;
            for (String d : plan) {
                if (count >= perTopic) break;
                for (int i = 0; i < sorted.size(); i++) {
                    T item = sorted.get(i);
                    if (!used[i] && t.equals(topic.apply(item)) && d.equals(difficulty.apply(item))) {
                        used[i] = true;
                        picked.add(item);
                        count++;
                        break;
                    }
                }
            }
            for (int i = 0; i < sorted.size() && count < perTopic; i++) {
                if (!used[i] && t.equals(topic.apply(sorted.get(i)))) {
                    used[i] = true;
                    picked.add(sorted.get(i));
                    count++;
                }
            }
        }

        int target = Math.min(topics.size() * perTopic, sorted.size());
        for (int i = 0; i < sorted.size() && picked.size() < target; i++) {
            if (!used[i]) {
                used[i] = true;
                picked.add(sorted.get(i));
            }
        }
        return picked;
    }

    /** testSetId: the game, then the fingerprint of the items as JavaScript's JSON.stringify writes them. */
    public static String label(String game, List<?> items) {
        return game + "-" + fingerprint(json(items));
    }

    /** FNV-1a, 32-bit, over UTF-16 units, as eight lowercase hex digits. */
    static String fingerprint(String text) {
        int hash = 0x811c9dc5;
        for (int i = 0; i < text.length(); i++) {
            hash ^= text.charAt(i);
            hash *= 0x01000193;
        }
        String hex = Integer.toHexString(hash);
        return "0".repeat(8 - hex.length()) + hex;
    }

    /** JSON.stringify for strings, numbers and nested lists of them. */
    static String json(Object value) {
        if (value instanceof String s) return jsonString(s);
        if (value instanceof Number n) return n.toString();
        if (value instanceof List<?> list) {
            StringBuilder out = new StringBuilder("[");
            for (int i = 0; i < list.size(); i++) {
                if (i > 0) out.append(',');
                out.append(json(list.get(i)));
            }
            return out.append(']').toString();
        }
        throw new IllegalArgumentException("Can't write " + value + " as a set item.");
    }

    static String jsonString(String s) {
        StringBuilder out = new StringBuilder(s.length() + 2).append('"');
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '"' -> out.append("\\\"");
                case '\\' -> out.append("\\\\");
                case '\b' -> out.append("\\b");
                case '\t' -> out.append("\\t");
                case '\n' -> out.append("\\n");
                case '\f' -> out.append("\\f");
                case '\r' -> out.append("\\r");
                default -> {
                    boolean lone = Character.isHighSurrogate(c)
                            ? i + 1 >= s.length() || !Character.isLowSurrogate(s.charAt(i + 1))
                            : Character.isLowSurrogate(c) && (i == 0 || !Character.isHighSurrogate(s.charAt(i - 1)));
                    if (c < 0x20 || lone) {
                        out.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
                    } else {
                        out.append(c);
                    }
                }
            }
        }
        return out.append('"').toString();
    }

    /**
     * byId: String.localeCompare with { numeric: true }. Runs of digits compare
     * by value, letters ignore case, and symbols sort before digits before
     * letters. Ties go to lowercase first, then to plain character order, the
     * way JavaScript orders "x" before "X" and "T2-01" before "T2-1".
     */
    static int compareIds(String a, String b) {
        int primary = comparePrimary(a, b);
        if (primary != 0) return primary;
        for (int i = 0; i < Math.min(a.length(), b.length()); i++) {
            char x = a.charAt(i);
            char y = b.charAt(i);
            if (x != y && Character.toLowerCase(x) == Character.toLowerCase(y)) {
                return Character.isLowerCase(x) ? -1 : 1;
            }
        }
        return a.compareTo(b);
    }

    private static int comparePrimary(String a, String b) {
        int i = 0;
        int j = 0;
        while (i < a.length() && j < b.length()) {
            char x = a.charAt(i);
            char y = b.charAt(j);
            if (Character.isDigit(x) && Character.isDigit(y)) {
                int ie = digitsEnd(a, i);
                int je = digitsEnd(b, j);
                int c = new BigInteger(a.substring(i, ie)).compareTo(new BigInteger(b.substring(j, je)));
                if (c != 0) return c;
                i = ie;
                j = je;
                continue;
            }
            int c = Integer.compare(kind(x), kind(y));
            if (c == 0) c = Character.compare(Character.toLowerCase(x), Character.toLowerCase(y));
            if (c != 0) return c;
            i++;
            j++;
        }
        return Integer.compare(a.length() - i, b.length() - j);
    }

    private static int digitsEnd(String s, int from) {
        int k = from;
        while (k < s.length() && Character.isDigit(s.charAt(k))) k++;
        return k;
    }

    private static int kind(char c) {
        if (Character.isDigit(c)) return 1;
        if (Character.isLetter(c)) return 2;
        return 0;
    }
}
