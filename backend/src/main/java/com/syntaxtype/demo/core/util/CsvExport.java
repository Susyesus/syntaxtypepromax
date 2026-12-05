package com.syntaxtype.demo.core.util;

import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;

import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;

/** The pieces every CSV export shares: the cell guard, the one date format, and the download response. */
public final class CsvExport {

    /**
     * The one pattern every exported timestamp uses, day first (SRS v3.0 T6.2
     * item 3, SDD 3.1.7). The MVP data flagged "POST before PRE" on 90 of 90
     * pairs because two exports wrote their dates differently.
     */
    private static final DateTimeFormatter EXPORT_TIME = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm:ss");

    private CsvExport() {
    }

    /**
     * One CSV cell. Names, sections and answers are typed by people, and a cell
     * that starts with = + - @ (or a tab or carriage return) runs as a formula
     * when the file opens in a spreadsheet, so it gets a leading ' to stay text.
     * A cell with a comma, quote or line break is quoted.
     */
    public static String cell(String value) {
        if (value == null) return "";
        String text = !value.isEmpty() && "=+-@\t\r".indexOf(value.charAt(0)) >= 0 ? "'" + value : value;
        boolean quote = text.indexOf(',') >= 0 || text.indexOf('"') >= 0
                || text.indexOf('\n') >= 0 || text.indexOf('\r') >= 0;
        return quote ? "\"" + text.replace("\"", "\"\"") + "\"" : text;
    }

    public static String time(LocalDateTime t) {
        return t == null ? "" : EXPORT_TIME.format(t);
    }

    /** Server times are Instants; shown in the server's zone, like the LocalDateTimes other columns hold. */
    public static String time(Instant t) {
        return t == null ? "" : time(LocalDateTime.ofInstant(t, ZoneId.systemDefault()));
    }

    public static ResponseEntity<byte[]> response(String content, String filename) {
        byte[] body = content.getBytes(StandardCharsets.UTF_8);
        HttpHeaders headers = new HttpHeaders();
        headers.setContentType(MediaType.parseMediaType("text/csv; charset=UTF-8"));
        headers.set(HttpHeaders.CONTENT_DISPOSITION, "attachment; filename=\"" + filename + "\"");
        headers.setContentLength(body.length);
        return ResponseEntity.ok().headers(headers).body(body);
    }
}
