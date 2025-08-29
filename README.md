# Microsoft Bot Framework Direct Line Integration

This service provides a bridge between Microsoft Bot Framework's Direct Line API and external webhook systems. It creates conversations, sends messages, and continuously polls for new activities to forward them via webhooks.

## Overview

The service acts as a middleware that:

- Creates and manages Bot Framework conversations via Direct Line API
- Sends messages to conversations on behalf of users
- Continuously polls conversations for new activities
- Forwards new activities to configured webhook endpoints

### Key Components

1. **REST API**: Endpoints for creating conversations and sending messages
2. **Polling System**: Background process that monitors conversations for new activities
3. **SQLite Database**: Tracks conversation state and polling timestamps
4. **Webhook Integration**: Forwards new activities to external systems

## Environment Variables

Create a `.env` file in the project root with the following variables:

### Required Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `PORT` | Port number for the HTTP server | `9000` |
| `DIRECT_LINE_SECRET_KEY` | Microsoft Bot Framework Direct Line secret key | `Dm2vBnvOZw7...` |
| `WEBHOOK_URL` | External endpoint to receive activity updates | `https://your-webhook.com/events` |
| `CONVERSATION_TIMEOUT_MS` | Milliseconds before inactive conversations are removed from polling | `1800000` (30 minutes) |
| `POLL_INTERVAL_MS` | Polling interval in milliseconds | `1000` (1 second) |

### Example .env File

```env
PORT=9000
DIRECT_LINE_SECRET_KEY=<YOUR_KEY>
WEBHOOK_URL=<YOUR_WEBHOOK_URL>
CONVERSATION_TIMEOUT_MS=1800000
POLL_INTERVAL_MS=1000
```

## API Endpoints

### Create Conversation

Creates a new conversation in Microsoft Bot Framework and adds it to the polling queue.

**Endpoint:** `POST /conversations`

**Request Body:** None required

**Response:**
```json
{
  "conversationId": "abc123xyz-us"
}
```

**Example:**
```bash
curl -X POST http://localhost:9000/conversations \
  -H "Content-Type: application/json"
```

### Send Message

Sends a message to an existing conversation. If the conversation isn't being polled yet, it's automatically added to the polling queue.

**Endpoint:** `POST /conversations/:conversationId/messages`

**Path Parameters:**
- `conversationId`: The Bot Framework conversation ID

**Request Body:**
```json
{
  "text": "Hello, World!",
  "userId": "user123",
  "name": "John Doe"
}
```

**Response:**
```json
{
  "activityId": "abc123xyz-us|0000001"
}
```

**Example:**
```bash
curl -X POST http://localhost:9000/conversations/abc123xyz-us/messages \
  -H "Content-Type: application/json" \
  -d '{
    "text": "Hello from external system",
    "userId": "external_user_123",
    "name": "External User"
  }'
```

## Webhook Integration

### Webhook Payload

When new activities are detected, the service sends a POST request to the configured `WEBHOOK_URL` with the following payload:

```json
{
  "conversationId": "abc123xyz-us",
  "activities": [
    {
      "type": "message",
      "id": "abc123xyz-us|0000001",
      "timestamp": "2025-08-29T15:30:00.123Z",
      "serviceUrl": "https://directline.botframework.com/",
      "channelId": "directline",
      "from": {
        "id": "<>",
        "name": "<>"
      },
      "conversation": {
        "id": "abc123xyz-us"
      },
      "text": "<>"
    }
  ]
}
```

## Installation & Setup

### Prerequisites

- Node.js (v18 or higher)
- npm or yarn
- Microsoft Bot Framework with Direct Line channel enabled

### Installation

1. Clone the repository
2. Install dependencies:
```bash
npm install
```
3. Create `.env` file with required environment variables
4. Start the service:
```bash
npm start
# or for development with auto-restart:
npx nodemon index.js
```

### Dependencies

- `express`: Web server framework
- `sqlite3`: Database for conversation tracking
- `dotenv`: Environment variable management
