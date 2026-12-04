package com.syntaxtype.demo.features.user.service;

import com.syntaxtype.demo.core.security.JwtUtil;
import com.syntaxtype.demo.core.security.LoginAttemptService;
import com.syntaxtype.demo.features.user.dto.requests.ChangePasswordRequest;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Lets a signed-in user change their own password.
 *
 * Kept apart from UserService on purpose: it needs the login throttle, and adding
 * that to UserService would change a constructor other code and tests build by hand.
 */
@Service
@RequiredArgsConstructor
public class PasswordChangeService {

    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;
    private final LoginAttemptService loginAttemptService;

    /**
     * Changes the password and returns a fresh token for the caller.
     *
     * Wrong current passwords count against the same per-account counter as login,
     * keyed by email, so a stolen token gets no extra guesses here. Bumping the
     * password version ends every other session; the returned token carries the new
     * version, so the caller stays signed in. A password the user chose is no longer
     * temporary, so this is also how a reset account finishes its reset.
     */
    @Transactional
    public String changeOwnPassword(Long userId, ChangePasswordRequest request) {
        User user = userRepository.findByUserId(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.UNAUTHORIZED));
        String account = user.getEmail();

        if (loginAttemptService.isBlocked(account)) {
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,
                    "Too many failed attempts for this account. Please wait a few minutes and try again.");
        }

        String newPassword = request.getNewPassword();
        NewPasswordRules.check(newPassword);

        String currentPassword = request.getCurrentPassword();
        if (currentPassword == null || !passwordEncoder.matches(currentPassword, user.getPassword())) {
            loginAttemptService.loginFailed(account);
            throw NewPasswordRules.badRequest("Current password is incorrect.");
        }
        loginAttemptService.loginSucceeded(account);

        // Only after the current password is proven: its answer says whether a
        // guess equals the current password, so it must not skip the throttle.
        NewPasswordRules.checkDifferent(newPassword, user.getPassword(), passwordEncoder);

        user.setPassword(passwordEncoder.encode(newPassword));
        user.setTempPassword(false);
        user.setPasswordVersion(user.getPasswordVersion() + 1);
        return jwtUtil.generateToken(userRepository.save(user));
    }
}
