require('dotenv').config();
const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const WebSocket = require('ws');

const PORT = process.env.PORT;
const DIRECT_LINE_SECRET_KEY = process.env.DIRECT_LINE_SECRET_KEY;
const CONVERSATION_TIMEOUT_MS = process.env.CONVERSATION_TIMEOUT_MS;
const WEBHOOK_URL = process.env.WEBHOOK_URL;

const db = new sqlite3.Database('./channel.db');
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS conversations (
        conversation_id TEXT PRIMARY KEY, 
        stream_url TEXT NOT NULL, 
        token TEXT,
        created_at INTEGER DEFAULT (strftime('%s', 'now') * 1000),
        last_activity INTEGER DEFAULT (strftime('%s', 'now') * 1000)
    )`, (err) => {
        if (err) {
            console.error('Error creating conversations table:', err);
        } else {
            db.all(`SELECT conversation_id, stream_url, token FROM conversations`, [], (err, rows) => {
                if (err) {
                    console.error('Error loading existing conversations:', err);
                } else {
                    rows.forEach(row => {
                        connectToConversationStream(row.conversation_id, row.stream_url, row.token);
                    });
                }
            });
        }
    });
});

const activeConnections = new Map();

express()
    .use(express.json())
    .post('/conversations', async (req, res) => {
        try {
            const response = await fetch('https://directline.botframework.com/v3/directline/conversations', {
                headers: {
                    Authorization: `Bearer ${DIRECT_LINE_SECRET_KEY}`,
                },
                method: 'POST',
            });

            if (!response.ok) {
                throw new Error(`Direct Line API error: ${response.status}`);
            }

            const { conversationId, streamUrl, token } = await response.json();

            db.run(
                `INSERT INTO conversations (conversation_id, stream_url, token) VALUES (?, ?, ?)`,
                [conversationId, streamUrl, token],
                function (err) {
                    if (err) {
                        console.error(`Database insert error for conversation ${conversationId}:`, err);
                    } else {
                        connectToConversationStream(conversationId, streamUrl, token);
                    }
                }
            );

            res.json({ conversationId });
        } catch (error) {
            console.error('Error creating conversation:', error);
            res.status(500).json({ error: 'Failed to create conversation' });
        }
    })
    .post('/conversations/:conversationId/messages', async (req, res) => {
        const { conversationId } = req.params;
        const { text, userId, name, channelData } = req.body;

        try {
            const row = await new Promise((resolve, reject) => {
                db.get(`SELECT * FROM conversations WHERE conversation_id = ?`, [conversationId], (err, row) => {
                    if (err) {
                        reject(err);
                    } else {
                        resolve(row);
                    }
                });
            });

            if (!row) {
                res.status(400).json({ error: 'Conversation is expired. Create a new conversation.' });
                return;
            }

            const messageBody = {
                type: 'message',
                from: { id: userId, name },
                text,
            };

            if (channelData) {
                messageBody.channelData = channelData;
            }

            const response = await fetch(`https://directline.botframework.com/v3/directline/conversations/${conversationId}/activities`, {
                headers: {
                    Authorization: `Bearer ${DIRECT_LINE_SECRET_KEY}`,
                    'Content-Type': 'application/json',
                },
                method: 'POST',
                body: JSON.stringify(messageBody),
            });

            if (!response.ok) {
                throw new Error(`Direct Line API error: ${response.status}`);
            }

            const { id: activityId } = await response.json();

            res.json({ activityId });
        } catch (error) {
            console.error('Error sending message:', error);
            res.status(500).json({ error: 'Failed to send message' });
        }
    })
    .listen(PORT, () => console.log(`Listening on ${PORT}`));

function connectToConversationStream(conversationId, streamUrl, token) {
    if (activeConnections.has(conversationId)) {
        return;
    }

    try {
        const ws = new WebSocket(streamUrl);
        activeConnections.set(conversationId, ws);

        ws.on('open', () => {
            ws.isAlive = true;
        });

        ws.on('pong', () => {
            ws.isAlive = true;
        });

        ws.on('message', async (data) => {
            try {
                const string = data.toString().trim();
                if (string === '') {
                    return;
                }
                const message = JSON.parse();
                if (message.activities && Array.isArray(message.activities) && message.activities.length > 0) {
                    await handleWebSocketActivities(conversationId, message.activities);
                }
            } catch (parseError) {
                console.error(`Error parsing WebSocket message`, {
                    data: data.toString(),
                    conversationId,
                    parseError
                });
            }
        });

        ws.on('close', (code, reason) => {
            db.run(`DELETE FROM conversations WHERE conversation_id = ?`, [conversationId], (deleteErr) => {
                if (deleteErr) {
                    console.error(`Database delete error for expired conversation ${conversationId}:`, deleteErr);
                }
            });
        });

    } catch (error) {
        db.run(`DELETE FROM conversations WHERE conversation_id = ?`, [conversationId], (deleteErr) => {
            if (deleteErr) {
                console.error(`Database delete error for expired conversation ${conversationId}:`, deleteErr);
            }
        });
    }
}

async function handleWebSocketActivities(conversationId, activities) {
    try {
        const now = Date.now();
        db.run(`UPDATE conversations SET last_activity = ? WHERE conversation_id = ?`, [now, conversationId], function (err) {
            if (err) console.error(`Database update error for conversation ${conversationId}:`, err);
        });

        if (activities.length > 0) {
            const webhookPayload = {
                conversationId: conversationId,
                activities: activities,
            };

            const webhookResponse = await fetch(WEBHOOK_URL, {
                headers: {
                    'Content-Type': 'application/json',
                },
                method: 'POST',
                body: JSON.stringify(webhookPayload),
            });

            if (!webhookResponse.ok) {
                const responseText = await webhookResponse.text();
                console.error(`Webhook HTTP error: ${webhookResponse.status} - ${responseText}`);
            }
        }
    } catch (webhookError) {
        console.error(`Webhook error for conversation ${conversationId}:`, webhookError);
    }
}

setInterval(() => {
    activeConnections.forEach((ws, conversationId) => {
        if (!ws.isAlive) {
            ws.terminate();
            activeConnections.delete(conversationId);
            return;
        }

        ws.isAlive = false;
        if (ws.readyState === WebSocket.OPEN) {
            ws.ping();
        }
    });
}, 30000);

setInterval(() => {
    const cutoffTime = Date.now() - CONVERSATION_TIMEOUT_MS;

    db.all(`SELECT conversation_id FROM conversations WHERE last_activity < ?`, [cutoffTime], (err, rows) => {
        if (err) {
            console.error('Error querying inactive conversations:', err);
            return;
        }

        rows.forEach(row => {
            const conversationId = row.conversation_id;

            const ws = activeConnections.get(conversationId);
            if (ws) {
                ws.close(1000, 'Conversation timeout');
                activeConnections.delete(conversationId);
            }

            db.run(`DELETE FROM conversations WHERE conversation_id = ?`, [conversationId], function (deleteErr) {
                if (deleteErr) {
                    console.error(`Database delete error for conversation ${conversationId}:`, deleteErr);
                }
            });
        });
    });
}, 60000);
