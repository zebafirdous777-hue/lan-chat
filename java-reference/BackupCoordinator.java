package com.lancontinuity.coordinator;

import java.io.IOException;
import java.net.ServerSocket;
import java.net.Socket;
import java.util.Map;
import java.util.concurrent.*;

public class BackupCoordinator {
    private final int port;
    private final ExecutorService workerPool = Executors.newCachedThreadPool();
    private final Map<String, String> mirroredSessions = new ConcurrentHashMap<>();
    private volatile boolean activeRouter = false;
    private ServerSocket serverSocket;

    public BackupCoordinator(int port) {
        this.port = port;
    }

    public void start() throws IOException {
        serverSocket = new ServerSocket(port);
        workerPool.submit(() -> {
            while (!serverSocket.isClosed()) {
                try {
                    Socket conn = serverSocket.accept();
                    if (activeRouter) {
                        workerPool.submit(() -> routeClient(conn));
                    } else {
                        workerPool.submit(() -> receiveReplication(conn));
                    }
                } catch (IOException ignored) {
                    break;
                }
            }
        });
    }

    public int promoteToActive() {
        this.activeRouter = true;
        return mirroredSessions.size();
    }

    private void receiveReplication(Socket conn) { /* Mirror session & queue state */ }
    private void routeClient(Socket conn) { /* Route active client messages after promotion */ }
}
