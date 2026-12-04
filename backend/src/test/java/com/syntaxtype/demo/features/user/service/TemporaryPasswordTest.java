package com.syntaxtype.demo.features.user.service;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.util.HashSet;
import java.util.Set;

import static org.assertj.core.api.Assertions.assertThat;

/**
 * The passwords a reset hands out. One reset in an integration test is a single
 * sample; these draw enough of them that a bias or a wrong character would show.
 */
class TemporaryPasswordTest {

    private static final int SAMPLES = 500;

    @Test
    @DisplayName("the alphabet leaves out characters that are easy to misread")
    void noLookAlikes() {
        assertThat(PasswordResetService.ALPHABET).doesNotContain("i", "l", "o", "0", "1");
    }

    @Test
    @DisplayName("every password is ten characters from that alphabet, all of it used, none repeated")
    void tenRandomCharacters() {
        Set<String> passwords = new HashSet<>();
        Set<Integer> characters = new HashSet<>();
        for (int i = 0; i < SAMPLES; i++) {
            String password = PasswordResetService.generate();
            assertThat(password).matches("[abcdefghjkmnpqrstuvwxyz23456789]{10}");
            passwords.add(password);
            password.chars().forEach(characters::add);
        }
        assertThat(passwords).hasSize(SAMPLES);
        assertThat(characters).hasSize(PasswordResetService.ALPHABET.length());
    }
}
