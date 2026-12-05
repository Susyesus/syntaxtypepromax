package com.syntaxtype.demo.features.user.service;

import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.features.lesson.repository.ScoreRepository;
import com.syntaxtype.demo.features.translation.repository.TranslationAttemptRepository;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.repository.StudentRepository;
import com.syntaxtype.demo.features.user.repository.TeacherRepository;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

/**
 * Deletes an account from Admin → Manage Users. It is meant for accounts with
 * nothing saved against them, such as test accounts and duplicates. Game
 * sessions are the study's data, so an account that has any is never deleted
 * from here.
 */
@Service
@RequiredArgsConstructor
public class AccountDeletionService {

    private final UserRepository userRepository;
    private final StudentRepository studentRepository;
    private final TeacherRepository teacherRepository;
    private final ScoreRepository scoreRepository;
    private final TranslationAttemptRepository translationAttemptRepository;

    /**
     * Deletes the account and its student or teacher profile. Refuses with a
     * 409 the caller's own account, an account with saved game sessions, and
     * an account other saved data still points to, such as a class.
     */
    @Transactional
    public void delete(Long userId, Long callerId) {
        if (userId.equals(callerId)) {
            throw conflict("You can't delete the account you're signed in with.");
        }
        User user = userRepository.findById(userId)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "User not found."));

        // Checked here rather than left to the scores table's foreign key, so
        // the sessions stay safe even on a database that lacks that key.
        if (scoreRepository.existsByUser_UserId(userId)) {
            throw conflict("This account has saved game sessions, so deleting it would delete study data.");
        }
        // A Translation Terminal round keeps its checked answers even when the
        // student left before the end and no session was saved.
        if (translationAttemptRepository.existsByUser_UserId(userId)) {
            throw conflict("This account has Translation Terminal answers saved, so deleting it would delete study data.");
        }

        try {
            if (user.getUserRole() == Role.STUDENT && studentRepository.existsById(userId)) {
                studentRepository.deleteById(userId);
            } else if (user.getUserRole() == Role.TEACHER && teacherRepository.existsById(userId)) {
                teacherRepository.deleteById(userId);
            }
            userRepository.deleteById(userId);
            userRepository.flush();
        } catch (DataIntegrityViolationException e) {
            throw conflict("This account still has saved data, such as a class, so it can't be deleted.");
        }
    }

    private static ResponseStatusException conflict(String reason) {
        return new ResponseStatusException(HttpStatus.CONFLICT, reason);
    }
}
