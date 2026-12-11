package com.lancontinuity.persistence;

import org.apache.poi.ss.usermodel.*;
import org.apache.poi.xssf.usermodel.XSSFWorkbook;
import java.io.*;
import java.nio.file.*;

public class ExcelPersistenceService {
    private final Path workbookPath = Paths.get("data", "lan-continuity.xlsx");

    public synchronized void appendChatLog(
            String messageId, String sender, String receiver,
            String content, String timestamp, long seq, String status) throws IOException {
        Files.createDirectories(workbookPath.getParent());
        XSSFWorkbook wb;
        if (Files.exists(workbookPath)) {
            try (InputStream in = Files.newInputStream(workbookPath)) {
                wb = new XSSFWorkbook(in);
            }
        } else {
            wb = new XSSFWorkbook();
            wb.createSheet("User Profiles");
            wb.createSheet("Chat Logs");
            wb.createSheet("Recovery Metadata");
        }
        Sheet chatSheet = wb.getSheet("Chat Logs");
        int nextRow = chatSheet.getLastRowNum() + 1;
        Row row = chatSheet.createRow(nextRow);
        row.createCell(0).setCellValue(messageId);
        row.createCell(1).setCellValue(sender);
        row.createCell(2).setCellValue(receiver);
        row.createCell(3).setCellValue(content);
        row.createCell(4).setCellValue(timestamp);
        row.createCell(5).setCellValue(seq);
        row.createCell(6).setCellValue(status);
        try (OutputStream out = Files.newOutputStream(workbookPath)) {
            wb.write(out);
        }
        wb.close();
    }
}
