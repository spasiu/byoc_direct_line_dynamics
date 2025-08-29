// Microsoft Bot Framework Direct Line API Integration
// This service creates conversations, sends messages, and polls for new activities
// to forward them via webhooks to external systems.

require('dotenv').config();
const express = require('express');
const sqlite3 = require('sqlite3').verbose();

// Environment configuration
const PORT = process.env.PORT;
const DIRECT_LINE_SECRET_KEY = process.env.DIRECT_LINE_SECRET_KEY;
const CONVERSATION_TIMEOUT_MS = process.env.CONVERSATION_TIMEOUT_MS; // Time before inactive conversations are removed
const POLL_INTERVAL_MS = process.env.POLL_INTERVAL_MS; // Not used - polling is hardcoded to 1000ms
const WEBHOOK_URL = process.env.WEBHOOK_URL; // External endpoint to receive activity updates

// Initialize SQLite database to track conversation polling state
const db = new sqlite3.Database('./channel.db');
// Store conversation IDs and their last polled timestamp (epoch milliseconds)
db.run(`CREATE TABLE IF NOT EXISTS conversations (conversation_id TEXT PRIMARY KEY, last_polled INTEGER DEFAULT 0)`);

express()
    .use(express.json())
    // Create a new conversation in Microsoft Bot Framework
    // Returns conversationId and automatically adds it to polling queue
    .post('/conversations', async (req, res) => {
        // Create conversation via Direct Line API
        const response = await fetch('https://directline.botframework.com/v3/directline/conversations', {
            headers: {
                Authorization: `Bearer ${DIRECT_LINE_SECRET_KEY}`,
            },
            method: 'POST',
        });
        const { conversationId } = await response.json();
        
        // Add new conversation to polling table with default last_polled = 0
        // This means all existing activities will be processed on first poll
        db.run(`INSERT INTO conversations (conversation_id) VALUES (?)`, [conversationId], function(err) {
            if (err) throw err;
        });

        res.json({ conversationId });

    })
    // Send a message to an existing conversation
    // If conversation isn't being polled yet, automatically add it to polling queue
    .post('/conversations/:conversationId/messages', async (req, res) => {
        const { conversationId } = req.params;
        const { text, userId, name } = req.body;
        
        // Send message to Bot Framework via Direct Line API
        const response = await fetch(`https://directline.botframework.com/v3/directline/conversations/${conversationId}/activities`, {
            headers: {
                Authorization: `Bearer ${DIRECT_LINE_SECRET_KEY}`,
                'Content-Type': 'application/json',
            },
            method: 'POST',
            body: JSON.stringify({
                type: 'message',
                from: { id: userId, name },
                text,
            }),
        });
        const { id: activityId } = await response.json();
        
        // Auto-discover conversations: if this conversation isn't in our polling table, add it
        // This handles cases where conversations exist in Bot Framework but weren't created via our API
        db.get(`SELECT conversation_id FROM conversations WHERE conversation_id = ?`, [conversationId], function(err, row) {
            if (err) {
                console.error(`Database query error for conversation ${conversationId}:`, err);
            } else if (!row) {
                // Conversation doesn't exist in polling table, add it with current timestamp
                // Setting last_polled to now prevents processing historical activities
                const currentTimestamp = Date.now();
                db.run(`INSERT INTO conversations (conversation_id, last_polled) VALUES (?, ?)`, [conversationId, currentTimestamp], function(insertErr) {
                    if (insertErr) {
                        console.error(`Database insert error for conversation ${conversationId}:`, insertErr);
                    }
                });
            }
        });
        
        res.json({ activityId });
    })
    .listen(PORT, () => console.log(`Listening on ${PORT}`));

// POLLING SYSTEM: Check for new activities every 1000ms (1 second)
// This system continuously monitors all tracked conversations for new activities
// and forwards them to the configured webhook endpoint.
setInterval(async () => {
    try {
        // Get all conversations currently being tracked
        const conversations = await new Promise((resolve, reject) => {
            db.all(`SELECT * FROM conversations`, [], (err, rows) => {
                if (err) {
                    reject(err);
                } else {
                    resolve(rows);
                }
            });
        });
        
        // Process each conversation individually
        for (const { conversation_id, last_polled } of conversations) {
            try {                
                // Fetch all activities from the Bot Framework for this conversation
                const response = await fetch(`https://directline.botframework.com/v3/directline/conversations/${conversation_id}/activities`, {
                    headers: {
                        Authorization: `Bearer ${DIRECT_LINE_SECRET_KEY}`,
                    },
                    method: 'GET',
                });
                
                if (!response.ok) {
                    console.error(`Failed to fetch activities for conversation ${conversation_id}: ${response.status}`);
                    continue;
                }
                
                const responseData = await response.json();
                const activities = responseData.activities || [];
                
                // Filter activities to only include ones newer than our last poll
                // Uses epoch timestamps (milliseconds) for accurate comparison
                const new_activities = activities.filter(activity => {
                    const activityEpoch = new Date(activity.timestamp).getTime();
                    const lastPolledEpoch = last_polled || 0;
                    return activityEpoch > lastPolledEpoch;
                });
                
                // Update our tracking timestamp to the latest activity we've processed
                if (new_activities.length > 0) {
                    const latestActivityEpoch = new Date(new_activities[new_activities.length - 1].timestamp).getTime();
                    db.run(`UPDATE conversations SET last_polled = ? WHERE conversation_id = ?`, [latestActivityEpoch, conversation_id], function(err) {
                        if (err) console.error(`Database update error for conversation ${conversation_id}:`, err);
                    });
                }

                // Send new activities to webhook endpoint if any were found
                if (new_activities.length) {
                    try {
                        await fetch(WEBHOOK_URL, {
                            headers: {
                                'Content-Type': 'application/json',
                            },
                            method: 'POST',
                            body: JSON.stringify({
                                conversationId: conversation_id,
                                activities: new_activities,
                            }),
                        });
                    } catch (webhookError) {
                        console.error(`Webhook error for conversation ${conversation_id}:`, webhookError);
                    }
                }
                
                // CLEANUP: Remove inactive conversations from polling
                // If no activity for longer than CONVERSATION_TIMEOUT_MS, stop polling
                if (activities.length) {
                    const latest_activity = activities[activities.length - 1];
                    const latest_activity_date = new Date(latest_activity.timestamp);
                    const now = new Date();
                    const time_since_latest_activity = now - latest_activity_date;
                    if (time_since_latest_activity > CONVERSATION_TIMEOUT_MS) {
                        db.run(`DELETE FROM conversations WHERE conversation_id = ?`, [conversation_id], function(err) {
                            if (err) console.error(`Database delete error for conversation ${conversation_id}:`, err);
                        });
                    }
                }
            } catch (conversationError) {
                console.error(`Error processing conversation ${conversation.conversation_id}:`, conversationError);
            }
        }
    } catch (error) {
        console.error(`Error in polling interval:`, error);
    }
}, 1000); // Poll every 1000 milliseconds (1 second)
