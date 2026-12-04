package com.syntaxtype.demo.features.user.service;

import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.core.security.LoginAttemptService;
import com.syntaxtype.demo.features.classroom.repository.ClassEnrollmentRepository;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.security.SecureRandom;

/**
 * For someone who forgot their password: an admin, or a teacher for a student in
 * one of their classes, gives the account a temporary password. The account has
 * to choose a new one the next time it signs in.
 */
@Slf4j
@Service
@RequiredArgsConstructor
public class PasswordResetService {

    // No i, l, o, 0 or 1: the password is read off one screen and typed on another.
    static final String ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
    static final int LENGTH = 10;

    static final String OWN_ACCOUNT = "Use Change password for your own account.";
    static final String ADMIN_ACCOUNT = "An admin's password can't be reset here.";
    static final String NOT_YOUR_STUDENT = "You can only reset passwords for students in your classes.";
    static final String NOT_FOUND = "Account not found.";

    private static final SecureRandom RANDOM = new SecureRandom();

    private final UserRepository userRepository;
    private final ClassEnrollmentRepository enrollmentRepository;
    private final PasswordEncoder passwordEncoder;
    private final LoginAttemptService loginAttemptService;

    /**
     * Sets a new temporary password and returns it. Only its hash is stored, so
     * this is the one time anyone sees it. Bumping the password version ends every
     * session the account had, and clearing its failed logins lifts a lockout,
     * which often comes with a forgotten password.
     */
    @Transactional
    public String reset(Long userId, User caller) {
        if (userId.equals(caller.getUserId())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, OWN_ACCOUNT);
        }
        User account = userRepository.findByUserId(userId).orElse(null);
        requireAllowed(caller, account);

        String temporary = generate();
        account.setPassword(passwordEncoder.encode(temporary));
        account.setTempPassword(true);
        account.setPasswordVersion(account.getPasswordVersion() + 1);
        userRepository.save(account);
        loginAttemptService.loginSucceeded(account.getEmail());

        log.info("Password reset for user {} ({}) by user {} ({})",
                account.getUserId(), account.getUserRole(), caller.getUserId(), caller.getUserRole());
        return temporary;
    }

    // A teacher gets the same answer for an account that doesn't exist as for one
    // that isn't theirs, so the endpoint can't be used to find out which ids exist.
    private void requireAllowed(User caller, User account) {
        if (caller.getUserRole() == Role.ADMIN) {
            if (account == null) {
                throw new ResponseStatusException(HttpStatus.NOT_FOUND, NOT_FOUND);
            }
            if (account.getUserRole() == Role.ADMIN) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN, ADMIN_ACCOUNT);
            }
            return;
        }
        boolean teachesStudent = caller.getUserRole() == Role.TEACHER
                && account != null
                && account.getUserRole() == Role.STUDENT
                && enrollmentRepository.existsByStudent_StudentIdAndClassroom_CreatedBy_TeacherId(
                        account.getUserId(), caller.getUserId());
        if (!teachesStudent) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, NOT_YOUR_STUDENT);
        }
    }

    static String generate() {
        StringBuilder password = new StringBuilder(LENGTH);
        for (int i = 0; i < LENGTH; i++) {
            password.append(ALPHABET.charAt(RANDOM.nextInt(ALPHABET.length())));
        }
        return password.toString();
    }
}
