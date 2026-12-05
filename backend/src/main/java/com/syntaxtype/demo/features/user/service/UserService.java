package com.syntaxtype.demo.features.user.service;

import com.syntaxtype.demo.core.security.CustomUserDetails;
import com.syntaxtype.demo.core.security.JwtUtil;
import com.syntaxtype.demo.features.user.entity.User;
import com.syntaxtype.demo.features.user.entity.Student;
import com.syntaxtype.demo.features.user.entity.Teacher;
import com.syntaxtype.demo.core.enums.Role;
import com.syntaxtype.demo.features.user.repository.UserRepository;
import com.syntaxtype.demo.features.user.dto.UserDTO;
import com.syntaxtype.demo.features.user.dto.requests.TempTeacherUpdate;
import com.syntaxtype.demo.features.user.dto.responses.AccountSetupResponse;
import com.syntaxtype.demo.core.exception.UsernameConflictException; // Corrected package name
import com.syntaxtype.demo.features.user.repository.StudentRepository;
import com.syntaxtype.demo.features.user.repository.TeacherRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;
import java.util.NoSuchElementException;

@Service
@RequiredArgsConstructor
public class UserService {
    private final UserRepository userRepository;
    private final PasswordEncoder passwordEncoder;
    private final JwtUtil jwtUtil;
    private final StudentRepository studentRepository;
    private final TeacherRepository teacherRepository;


    public List<UserDTO> findAll() {
        List<User> users = userRepository.findAll();
        return users.stream().map(this::convertToDTO).toList();
    }

    public Optional<UserDTO> findByUserId(Long userId) {
        return userRepository.findByUserId(userId).map(this::convertToDTO);
    }

    public Optional<User> findUserEntityById(Long userId) {
        return userRepository.findByUserId(userId);
    }


    public Optional<UserDTO> findByUsername(String username) {
        return userRepository.findByUsername(username).map(this::convertToDTO);
    }

    public User findByEmail(String email) {
        return userRepository.findByEmail(email).orElse(null);
    }

    public List<UserDTO> findByUserRole(Role userRole) {
        return userRepository.findByUserRole(userRole).stream().map(this::convertToDTO).toList();
    }

    public List<UserDTO> findByIsTempPassword(boolean isTempPassword) {
        return userRepository.findByIsTempPassword(isTempPassword).stream().map(this::convertToDTO).toList();
    }

    public List<UserDTO> findByCreatedAt(LocalDateTime createdAt) {
        return userRepository.findByCreatedAt(createdAt).stream().map(this::convertToDTO).toList();
    }

    public UserDTO save(UserDTO userDTO) {
        User user = convertFromDTO(userDTO);
        user.setPassword(passwordEncoder.encode(user.getPassword()));
        return convertToDTO(userRepository.save(user));
    }

    public UserDTO saveUserWithUserRole(UserDTO userDTO) {
        User user = convertFromDTO(userDTO);
        user.setUserRole(Role.USER);
        user.setPassword(passwordEncoder.encode(user.getPassword()));
        return convertToDTO(userRepository.save(user));
    }

    public UserDTO saveUserWithAdminRole(UserDTO userDTO) {
        User user = convertFromDTO(userDTO);
        user.setUserRole(Role.ADMIN);
        user.setPassword(passwordEncoder.encode(user.getPassword()));
        return convertToDTO(userRepository.save(user));
    }

    public UserDTO saveUserWithTeacherRole(UserDTO userDTO) {
        User user = convertFromDTO(userDTO);
        user.setUserRole(Role.TEACHER);
        user.setPassword(passwordEncoder.encode(user.getPassword()));
        User savedUser = userRepository.save(user);
        getOrCreateTeacherProfile(savedUser);
        return convertToDTO(savedUser);
    }

    public UserDTO saveUserWithStudentRole(UserDTO userDTO) {
        User user = convertFromDTO(userDTO);
        user.setUserRole(Role.STUDENT);
        user.setPassword(passwordEncoder.encode(user.getPassword()));
        User savedUser = userRepository.save(user);
        getOrCreateStudentProfile(savedUser);
        return convertToDTO(savedUser);
    }

    /**
     * Returns the Student profile linked to the user, creating a placeholder one if it does
     * not exist yet. Registration only collects username/email/password, but classroom
     * enrollment (and other student features) require a linked Student row; the student can
     * fill in the remaining profile fields later. Also self-heals accounts that were created
     * before profile rows were provisioned at registration.
     */
    @org.springframework.transaction.annotation.Transactional
    public Student getOrCreateStudentProfile(User user) {
        return studentRepository.findByUser_UserId(user.getUserId())
                .orElseGet(() -> {
                    // Use a managed User from this transaction; the passed-in one may be
                    // detached (e.g. loaded during authentication), and the profile's
                    // cascade=ALL would otherwise try to re-persist a detached entity.
                    User managedUser = userRepository.findByUserId(user.getUserId())
                            .orElseThrow(() -> new NoSuchElementException(
                                    "User not found with ID: " + user.getUserId()));
                    return studentRepository.save(Student.builder()
                            .user(managedUser)
                            .firstName("")
                            .lastName("")
                            .universityEmail(managedUser.getEmail())
                            .course("")
                            .yearLevel("")
                            .className("")
                            .section("")
                            .build());
                });
    }

    /** Teacher counterpart of {@link #getOrCreateStudentProfile(User)}. */
    @org.springframework.transaction.annotation.Transactional
    public Teacher getOrCreateTeacherProfile(User user) {
        return teacherRepository.findByUser_UserId(user.getUserId())
                .orElseGet(() -> {
                    User managedUser = userRepository.findByUserId(user.getUserId())
                            .orElseThrow(() -> new NoSuchElementException(
                                    "User not found with ID: " + user.getUserId()));
                    return teacherRepository.save(Teacher.builder()
                            .user(managedUser)
                            .firstName("")
                            .lastName("")
                            .institution("")
                            .subject("")
                            .build());
                });
    }

    public UserDTO updateEmail(Long userId, String newEmail) {
        Optional<User> userOpt = userRepository.findByUserId(userId);
        if (userOpt.isPresent()) {
            User user = userOpt.get();
            user.setEmail(newEmail);
            return convertToDTO(userRepository.save(user));
        }
        return null;
    }

    public boolean existsByUsername(String username) {
        return userRepository.existsByUsername(username);
    }

    public boolean existsByEmail(String email) {
        return userRepository.existsByEmail(email);
    }

    public AccountSetupResponse updateTempTeacher(Long userIdFromPath, TempTeacherUpdate updateRequest) {
        Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
        if (authentication == null || !(authentication.getPrincipal() instanceof CustomUserDetails)) {
            throw new AccessDeniedException("User not authenticated properly.");
        }

        CustomUserDetails authenticatedUserDetails = (CustomUserDetails) authentication.getPrincipal();
        User authenticatedUserEntity = authenticatedUserDetails.getUser(); // Assuming CustomUserDetails has getUser()

        if (!userIdFromPath.equals(authenticatedUserEntity.getUserId())) {
            throw new AccessDeniedException("User not authorized to update this account.");
        }

        User userToUpdate = userRepository.findByUserId(userIdFromPath)
                .orElseThrow(() -> new java.util.NoSuchElementException("User not found with ID: " + userIdFromPath));

        if (userToUpdate.getUserRole() != Role.TEACHER) {
            throw new AccessDeniedException("This operation is only allowed for users with the TEACHER role.");
        }

        if (!userToUpdate.isTempPassword()) {
            throw new IllegalStateException("Account setup has already been completed or is not required for this user.");
        }

        // Setup is where a teacher leaves the temporary password behind, so it takes a
        // new one under Change password's rules. Otherwise it could clear the flag and
        // keep a password the admin, or whoever reset it, still knows.
        String newPassword = updateRequest.getPassword();
        NewPasswordRules.check(newPassword);
        NewPasswordRules.checkDifferent(newPassword, userToUpdate.getPassword(), passwordEncoder);

        // Update username if provided and different
        if (updateRequest.getUsername() != null && !updateRequest.getUsername().isEmpty() && !updateRequest.getUsername().equals(userToUpdate.getUsername())) {
            if (userRepository.existsByUsername(updateRequest.getUsername())) {
                throw new UsernameConflictException("Username '" + updateRequest.getUsername() + "' is already taken.");
            }
            userToUpdate.setUsername(updateRequest.getUsername());
        }

        userToUpdate.setPassword(passwordEncoder.encode(newPassword));
        userToUpdate.setTempPassword(false);
        // Like Change password, this ends every older session; the token below has the new version.
        userToUpdate.setPasswordVersion(userToUpdate.getPasswordVersion() + 1);
        User savedUser = userRepository.save(userToUpdate);

        // Generate a new token with updated claims (isTempPassword = false)
        String newToken = jwtUtil.generateToken(savedUser);
        return new AccountSetupResponse(newToken, convertToDTO(savedUser));
    }

    public UserDTO convertToDTO(User user) {
        if (user == null) return null;

        return UserDTO.builder()
                .userId(user.getUserId())
                .username(user.getUsername())
                .email(user.getEmail())
                .password(null) // Ensure password is not sent to frontend
                .userRole(user.getUserRole())
                .isTempPassword(user.isTempPassword())
                .createdAt(user.getCreatedAt())
                .build();
    }

    public User convertFromDTO(UserDTO userDTO) {
        if (userDTO == null) return null;

        User user = new User();

        // The client's userId is deliberately not mapped. Every caller of this method is a
        // create path, and a non-null ID makes Spring Data treat the entity as detached, so
        // save() issues a merge (UPDATE) instead of an INSERT. Because /api/auth/register is
        // public, mapping it let an unauthenticated request overwrite any existing account —
        // including an admin — by posting that account's ID with fresh, non-colliding
        // username and email values, which sail past the duplicate guards in AuthController.
        user.setUsername(userDTO.getUsername());
        user.setEmail(userDTO.getEmail());

        if (userDTO.getPassword() != null && !userDTO.getPassword().isBlank()) {
            user.setPassword(userDTO.getPassword());
        }

        if (user.getUserRole() == null && userDTO.getUserRole() != null) {
            user.setUserRole(userDTO.getUserRole());
        }
        user.setTempPassword(userDTO.isTempPassword());
        user.setCreatedAt(userDTO.getCreatedAt());

        return user;
    }
}