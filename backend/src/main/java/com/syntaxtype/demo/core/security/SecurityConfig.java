package com.syntaxtype.demo.core.security;



import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.config.annotation.authentication.builders.AuthenticationManagerBuilder;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.authentication.UsernamePasswordAuthenticationFilter;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;
import org.springframework.beans.factory.annotation.Value;


import java.util.List;
@Configuration
@EnableWebSecurity
@EnableMethodSecurity(prePostEnabled = true)

public class SecurityConfig {

    @Value("${FRONTEND_URL:http://localhost:3000}")
    private String frontendUrl;

    private final CustomUserDetailsService userDetailsService;
    private final JwtAuthFilter jwtAuthFilter;

    public SecurityConfig(CustomUserDetailsService userDetailsService, JwtAuthFilter jwtAuthFilter) {
        this.userDetailsService = userDetailsService;
        this.jwtAuthFilter = jwtAuthFilter;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(HttpSecurity http) throws Exception {
        http
                .csrf(csrf -> csrf.disable())
                .cors(cors -> cors.configurationSource(corsConfigurationSource()))
                .sessionManagement(session -> session.sessionCreationPolicy(SessionCreationPolicy.STATELESS))
                .authorizeHttpRequests(authorize -> authorize
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        // Public endpoints
                        .requestMatchers("/api/auth/login", "/api/auth/register", "/api/auth/register/student").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/leaderboards/global/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/leaderboards/game/**").permitAll()
                        .requestMatchers(HttpMethod.GET, "/api/leaderboards/user/**").permitAll()
                        // With a temporary password, an account can only choose its own
                        // and read its own profile (TemporaryPasswordAccess says why).
                        // Health is a constant "OK" that tests use to ask whether a token
                        // is still accepted.
                        .requestMatchers(HttpMethod.GET, "/api/health").authenticated()
                        .requestMatchers(HttpMethod.PATCH, "/api/users/me/password").authenticated()
                        .requestMatchers(HttpMethod.PUT, "/api/users/update-temp-teacher/{userId}")
                                .access(TemporaryPasswordAccess.ownAccountWhileTemporary())
                        .requestMatchers(HttpMethod.GET, "/api/students/user/{userId}", "/api/teachers/user/{userId}")
                                .access(TemporaryPasswordAccess.ownAccountWhileTemporary())
                        // Everything else under /api needs an account that has chosen its password
                        .requestMatchers("/api/**").access(TemporaryPasswordAccess.passwordChosen())
                        // springdoc serves these outside /api, so without an explicit rule
                        // they fall through to anyRequest().permitAll() and hand anonymous
                        // callers the whole endpoint map. Both the bare path and the
                        // wildcard are listed because the two matcher implementations
                        // disagree about whether /path/** covers /path itself.
                        .requestMatchers("/v3/api-docs", "/v3/api-docs/**", "/v3/api-docs.yaml",
                                "/swagger-ui", "/swagger-ui/**", "/swagger-ui.html").hasRole("ADMIN")
                        // Static files, root page, etc.
                        .anyRequest().permitAll()
                )
                .exceptionHandling(handling -> handling.accessDeniedHandler(TemporaryPasswordAccess.deniedHandler()))
                .addFilterBefore(jwtAuthFilter, UsernamePasswordAuthenticationFilter.class);

        return http.build();
    }

    @Bean
    public BCryptPasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public AuthenticationManager authenticationManager(HttpSecurity http) throws Exception {
        AuthenticationManagerBuilder authBuilder = http.getSharedObject(AuthenticationManagerBuilder.class);
        authBuilder.userDetailsService(userDetailsService).passwordEncoder(passwordEncoder());
        return authBuilder.build();
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource() {
        CorsConfiguration config = new CorsConfiguration();
        // Local dev origins are always allowed. Production origin(s) come from the
        // FRONTEND_URL env var (comma-separated for multiple, e.g. a Vercel URL).
        List<String> allowedOrigins = new java.util.ArrayList<>(
                List.of("http://localhost:3000", "http://localhost:5173"));
        if (frontendUrl != null && !frontendUrl.isEmpty()) {
            for (String origin : frontendUrl.split(",")) {
                // The browser Origin header never has a trailing slash, so strip it
                // to avoid a silent no-match that surfaces as a CORS error.
                String trimmed = origin.trim().replaceAll("/+$", "");
                if (!trimmed.isEmpty() && !allowedOrigins.contains(trimmed)) {
                    allowedOrigins.add(trimmed);
                }
            }
        }
        config.setAllowedOrigins(allowedOrigins);
        // PATCH was missing, so browsers refused every PATCH request at preflight
        // (CorsPreflightTest). Authorization is unchanged: this only lets the browser send it.
        config.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        config.setAllowedHeaders(List.of("*"));
        config.setExposedHeaders(List.of("Authorization"));
        config.setAllowCredentials(true);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", config);
        return source;
    }
}
