package com.syntaxtype.demo.features.translation;

import com.syntaxtype.demo.features.translation.service.AnswerCheck;
import com.syntaxtype.demo.features.translation.service.AnswerCheck.Mismatch;
import com.syntaxtype.demo.features.translation.service.AnswerCheck.Result;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Nested;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@DisplayName("Translation answer check")
class AnswerCheckTest {

    private static Result check(String answer, String... accepted) {
        return AnswerCheck.check(answer, List.of(accepted));
    }

    @Nested
    @DisplayName("accepts")
    class Accepts {

        @Test
        @DisplayName("any spacing, line breaks and comments (SRS: int x=1; and int x = 1;)")
        void spacing() {
            assertThat(check("int x=1;", "int x = 1;").correct()).isTrue();
            assertThat(check("  int\n x =\t1 ; // done", "int x = 1;").correct()).isTrue();
            assertThat(check("int /* n */ x = 1;", "int x = 1;").matchedAnswer()).isZero();
        }

        @Test
        @DisplayName("an accepted variant, and says which one matched")
        void variant() {
            Result r = check("count += 1;", "count++;", "++count;", "count += 1;");
            assertThat(r.correct()).isTrue();
            assertThat(r.matchedAnswer()).isEqualTo(2);
            assertThat(r.mismatch()).isNull();
        }

        @Test
        @DisplayName("a header followed by { or {}")
        void headerBrace() {
            assertThat(check("if (x == 0) {", "if (x == 0)").correct()).isTrue();
            assertThat(check("if (x == 0) { }", "if (x == 0)").correct()).isTrue();
            assertThat(check("} else if (s >= 75) {", "else if (s >= 75)", "} else if (s >= 75)").matchedAnswer())
                    .isEqualTo(1);
        }
    }

    @Nested
    @DisplayName("rejects")
    class Rejects {

        @Test
        @DisplayName("a brace after a statement that isn't a header")
        void braceAfterStatement() {
            assertThat(check("count++; {", "count++;").correct()).isFalse();
        }

        @Test
        @DisplayName("more than {} after a header")
        void moreAfterHeader() {
            Result r = check("if (x == 0) { y = 1; }", "if (x == 0)");
            assertThat(r.correct()).isFalse();
            assertThat(r.mismatch().found()).isEqualTo("y");
            assertThat(r.mismatch().expected()).isNull();
            assertThat(r.mismatch().index()).isEqualTo(7);
        }

        @Test
        @DisplayName("one or two tokens after a header other than { or {}, like the stray ; that empties an if")
        void otherShortTailAfterHeader() {
            for (String answer : List.of("if (lives == 0);", "if (lives == 0) }", "if (lives == 0) { {", "if (lives == 0) {;", "if (lives == 0) x")) {
                assertThat(check(answer, "if (lives == 0)").correct()).as(answer).isFalse();
            }
        }

        @Test
        @DisplayName("the wrong case, since C is case-sensitive")
        void caseMatters() {
            Result r = check("Int lives = 3;", "int lives = 3;");
            assertThat(r.correct()).isFalse();
            assertThat(r.mismatch().feedbackText()).isEqualTo("C is case-sensitive: write `int`, not `Int`.");
        }
    }

    @Nested
    @DisplayName("on a wrong answer, points at the first wrong token")
    class Feedback {

        @Test
        @DisplayName("a missing semicolon at the end")
        void missingSemicolon() {
            Mismatch m = check("int lives = 3 ", "int lives = 3;").mismatch();
            assertThat(m.index()).isEqualTo(4);
            assertThat(m.found()).isNull();
            assertThat(m.expected()).isEqualTo(";");
            assertThat(m.start()).isEqualTo(13);
            assertThat(m.end()).isEqualTo(13);
            assertThat(m.feedbackText())
                    .isEqualTo("Your answer stops too early: `;` comes next. A semicolon ends a C statement.");
        }

        @Test
        @DisplayName("= for ==")
        void assignForCompare() {
            Mismatch m = check("if (lives = 0)", "if (lives == 0)").mismatch();
            assertThat(m.found()).isEqualTo("=");
            assertThat(m.expected()).isEqualTo("==");
            assertThat(m.start()).isEqualTo(10);
            assertThat(m.end()).isEqualTo(11);
            assertThat(m.feedbackText()).isEqualTo("Use `==` to compare. A single `=` stores a value.");
        }

        @Test
        @DisplayName("a wrong name, with where it is")
        void wrongName() {
            Mismatch m = check("int live = 3;", "int lives = 3;").mismatch();
            assertThat(m.index()).isEqualTo(1);
            assertThat(m.start()).isEqualTo(4);
            assertThat(m.end()).isEqualTo(8);
            assertThat(m.feedbackText()).isEqualTo("Expected `lives` here, not `live`. Names must match the prompt exactly.");
        }

        @Test
        @DisplayName("a token too many")
        void extraToken() {
            Mismatch m = check("return 0;;", "return 0;").mismatch();
            assertThat(m.found()).isEqualTo(";");
            assertThat(m.expected()).isNull();
            assertThat(m.start()).isEqualTo(9);
            assertThat(m.feedbackText()).isEqualTo("Remove `;`: the answer is complete before it.");
        }

        @Test
        @DisplayName("an empty answer")
        void empty() {
            Mismatch m = check("   ", "int lives = 3;").mismatch();
            assertThat(m.index()).isZero();
            assertThat(m.start()).isZero();
            assertThat(m.end()).isZero();
            assertThat(m.feedbackText()).isEqualTo("Your answer is empty. It starts with `int`.");
        }

        @Test
        @DisplayName("measured against the accepted answer the student was following")
        void closestVariant() {
            Mismatch m = check("count = count + 2;", "count++;", "count = count + 1;").mismatch();
            assertThat(m.index()).isEqualTo(4);
            assertThat(m.found()).isEqualTo("2");
            assertThat(m.expected()).isEqualTo("1");
            assertThat(m.feedbackText()).isEqualTo("Expected `1` here, not `2`. Check the number in the prompt.");
        }

        @Test
        @DisplayName("past the { or {} a header may end with")
        void pastHeaderBrace() {
            Mismatch m = check("while (n > 0) { } x", "while (n > 0)").mismatch();
            assertThat(m.index()).isEqualTo(8);
            assertThat(m.found()).isEqualTo("x");
        }

        @Test
        @DisplayName("with a hint for each kind of token")
        void hints() {
            assertThat(check("printf(\"Hi\");", "printf(\"Hi!\");").mismatch().feedbackText())
                    .endsWith("Check the text inside the quotes.");
            assertThat(check("char c = 'N';", "char c = 'Y';").mismatch().feedbackText())
                    .endsWith("Check the character inside the single quotes.");
            assertThat(check("float x = 1;", "int x = 1;").mismatch().feedbackText())
                    .endsWith("Check the keyword or type the prompt asks for.");
            assertThat(check("x = a - b;", "x = a + b;").mismatch().feedbackText())
                    .endsWith("Check the operator the prompt asks for.");
            assertThat(check("f(a b);", "f(a, b);").mismatch().feedbackText())
                    .endsWith("A comma separates the parts.");
            assertThat(check("if x > 0)", "if (x > 0)").mismatch().feedbackText())
                    .endsWith("Conditions and arguments go inside parentheses.");
            assertThat(check("do } while", "do { } while").mismatch().feedbackText())
                    .endsWith("Braces open and close a block.");
        }

        @Test
        @DisplayName("keeps long tokens to 200 characters")
        void longToken() {
            String longText = "\"" + "a".repeat(300) + "\"";
            Mismatch m = check("printf(" + longText + ");", "printf(\"b\");").mismatch();
            assertThat(m.found()).hasSize(200);
            assertThat(m.feedbackText().length()).isLessThanOrEqualTo(500);
        }
    }

    @Test
    @DisplayName("gives the normalised answer the comparison used")
    void normalised() {
        assertThat(check("int  x=1 ;", "int x = 1;").normalisedAnswer()).isEqualTo("int x = 1 ;");
    }

    @Test
    @DisplayName("needs an expected answer")
    void needsAnswer() {
        assertThatThrownBy(() -> AnswerCheck.check("x", List.of())).isInstanceOf(IllegalArgumentException.class);
    }
}
