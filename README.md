# Microsoft Bot Framework Direct Line Integration

This service provides a bridge between Microsoft Bot Framework's Direct Line API and external webhook systems. It creates conversations, sends messages, and monitors activities in real-time via WebSockets to forward them via webhooks.

## Overview

The service acts as a middleware that:
- Creates and manages Bot Framework conversations via Direct Line API
- Sends messages to conversations on behalf of users
- Monitors conversations for new activities in real-time via WebSocket connections
- Forwards new activities to configured webhook endpoints immediately
- Automatically manages conversation lifecycle and cleanup

## Architecture

### Key Components

1. **REST API**: Endpoints for creating conversations and sending messages
2. **WebSocket System**: Real-time connections to Direct Line stream URLs for instant activity monitoring
3. **SQLite Database**: Tracks conversation state, WebSocket URLs, and activity timestamps
4. **Webhook Integration**: Forwards new activities to external systems in real-time

## Environment Variables

Create a `.env` file in the project root with the following variables:

### Required Variables

| Variable | Description | Example |
|----------|-------------|---------|
| `PORT` | Port number for the HTTP server | `9000` |
| `DIRECT_LINE_SECRET_KEY` | Microsoft Bot Framework Direct Line secret key | `Dm2vBnvOZw7...` |
| `WEBHOOK_URL` | External endpoint to receive activity updates | `https://your-webhook.com/events` |
| `CONVERSATION_TIMEOUT_MS` | Milliseconds before inactive conversations are removed from monitoring | `1800000` (30 minutes) |

### Example .env File

```env
PORT=9000
DIRECT_LINE_SECRET_KEY=<YOUR_KEY>
WEBHOOK_URL=<YOUR_WEBHOOK_URL>
CONVERSATION_TIMEOUT_MS=1800000
```

## API Endpoints

### Create Conversation

Creates a new conversation in Microsoft Bot Framework and automatically establishes a WebSocket connection for real-time activity monitoring.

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

Sends a message to an existing conversation. If the conversation isn't being monitored yet, it automatically establishes a WebSocket connection for real-time activity monitoring. Now supports optional `channelData` for custom context.

**Endpoint:** `POST /conversations/:conversationId/messages`

**Path Parameters:**
- `conversationId`: The Bot Framework conversation ID

**Request Body:**
```json
{
  "text": "Hello, World!",
  "userId": "user123",
  "name": "John Doe",
  "channelData": {
    "channeltype": "custom",
    "conversationcontext": {
      "Workstream": "BYOC",
      "Priority": "Normal"
    },
    "customercontext": {
      "email": "user@example.com",
      "phonenumber": "1234567890"
    }
  }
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
