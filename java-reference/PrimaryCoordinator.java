package com.lancontinuity.coordinator;

import java.io.IOException;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.concurrent.*;

public class PrimaryCoordinator {
    private final int port;
    private final ExecutorService clientPool = Executors.newCachedThreadPool();
    private final ScheduledExecutorService heartbeatExec = Executors.newSingleThreadScheduledExecutor();
    private final PriorityBlockingQueue<String> priorityQueue = new PriorityBlockingQueue<>();
    private volatile boolean running = false;
    private ServerSocket serverSocket;

    public PrimaryCoordinator(int port) {
        this.port = port;
    }

    public void start() throws IOException {
        running = true;
        serverSocket = new ServerSocket(port);
        heartbeatExec.scheduleAtFixedRate(() -> {
            if (running) {
                // Broadcast heartbeat & replicate sessions to BackupCoordinator
            }
        }, 0, 1500, TimeUnit.MILLISECONDS);

        clientPool.submit(() -> {
            while (running) {
                try {
                    Socket client = serverSocket.accept();
                    clientPool.submit(() -> handleClient(client));
                } catch (IOException ignored) {
                    if (!running) break;
                }
            }
        });
    }

    private void handleClient(Socket client) {
        // Authenticate, frame messages, enqueue in priorityQueue, replicate to Backup
    }

    public void simulateFailure() throws IOException {
        running = false;
        heartbeatExec.shutdownNow();
        if (serverSocket != null) serverSocket.close();
        clientPool.shutdownNow();
    }
}
