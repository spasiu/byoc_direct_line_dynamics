require('dotenv').config();

const DIRECT_LINE_SECRET_KEY = process.env.DIRECT_LINE_SECRET_KEY;
const WEBHOOK_URL = process.env.WEBHOOK_URL;

async function debugPolling() {
    console.log('=== DEBUG POLLING ===');
    
    const conversation_id = 'HBoFNvTASLaBfr94Nv9xb6-us';
    const last_polled = 0;
    
    console.log(`Conversation ID: ${conversation_id}`);
    console.log(`Last polled: ${last_polled}`);
    
    try {
        const response = await fetch(`https://directline.botframework.com/v3/directline/conversations/${conversation_id}/activities`, {
            headers: {
                Authorization: `Bearer ${DIRECT_LINE_SECRET_KEY}`,
            },
            method: 'GET',
        });
        
        if (!response.ok) {
            console.error(`Failed to fetch activities: ${response.status}`);
            return;
        }
        
        const responseData = await response.json();
        const activities = responseData.activities || [];
        
        console.log(`Total activities: ${activities.length}`);
        console.log('Activities:', JSON.stringify(activities, null, 2));
        
        const new_activities = activities.filter(activity => {
            // Convert timestamp to Date object for proper comparison
            const activityDate = new Date(activity.timestamp);
            const lastPolledDate = new Date(last_polled || 0);
            console.log(`Comparing: activity.timestamp "${activity.timestamp}" (${activityDate.getTime()}) > last_polled ${last_polled} (${lastPolledDate.getTime()})`);
            const result = activityDate > lastPolledDate;
            console.log(`Result: ${result}`);
            return result;
        });
        
        console.log(`New activities: ${new_activities.length}`);
        
        if (new_activities.length > 0) {
            console.log('New activities found:', new_activities.map(a => ({ 
                id: a.id, 
                type: a.type, 
                text: a.text || '[no text]', 
                timestamp: a.timestamp 
            })));
            
            console.log(`Would send webhook to: ${WEBHOOK_URL}`);
            console.log('Webhook payload:', JSON.stringify({
                conversationId: conversation_id,
                activities: new_activities,
            }, null, 2));
        } else {
            console.log('No new activities to process');
        }
        
    } catch (error) {
        console.error('Error:', error);
    }
}

debugPolling();
