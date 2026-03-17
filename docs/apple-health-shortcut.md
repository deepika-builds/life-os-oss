# Apple Health → Life OS Shortcut Setup

## Quick Setup (5 minutes)

Open **Shortcuts** on your iPhone and create a new shortcut:

### Step-by-step:

1. **Open Shortcuts app** → tap **+** → name it "Life OS Sync"

2. **Add action: "Find Health Samples"**
   - Type: Steps
   - Starting Date: Start of Today
   - Ending Date: Now
   - Group By: Day

3. **Add action: "Set Variable"**
   - Variable name: `steps`
   - Value: Sum of the health samples

4. **Add action: "Find Health Samples"**
   - Type: Active Energy
   - Starting Date: Start of Today
   - Ending Date: Now
   - Group By: Day

5. **Add action: "Set Variable"**
   - Variable name: `activeCal`
   - Value: Sum of the health samples

6. **Add action: "Find Health Samples"**
   - Type: Resting Energy
   - Starting Date: Start of Today
   - Ending Date: Now
   - Group By: Day

7. **Add action: "Set Variable"**
   - Variable name: `restingCal`
   - Value: Sum of the health samples

8. **Add action: "Get Contents of URL"** (this sends the data)
   - URL: `https://life-os-pi-one.vercel.app/api/health/apple-sync`
   - Method: POST
   - Headers:
     - `Content-Type`: `application/json`
     - `Authorization`: `Bearer YOUR_API_SECRET`
   - Request Body (JSON):
     ```json
     {
       "date": "{Current Date, format: yyyy-MM-dd}",
       "steps": "{steps}",
       "activeCalories": "{activeCal}",
       "restingCalories": "{restingCal}",
       "workouts": []
     }
     ```

9. **Save the shortcut**

### Automate it:

1. Go to **Shortcuts → Automation** tab
2. Tap **+** → **Create Personal Automation**
3. Choose **Time of Day** → set to **10:00 PM** → **Daily**
4. Action: **Run Shortcut** → select "Life OS Sync"
5. Turn OFF "Ask Before Running"

This will push your Apple Health data to Life OS every night at 10pm.

### For workouts (optional, more advanced):

To also sync workouts, add before the URL step:

1. **Find Health Samples** → Type: Workouts → Starting: Start of Today
2. **Repeat with Each** → for each workout:
   - Get workout type, duration, calories
   - Append to a list
3. Include the workout list in the JSON body

### Testing:

Run the shortcut manually first. Check your Life OS Fitness page to verify the data shows up.

### Troubleshooting:

- **"Not Authorized"**: Make sure the Authorization header has `Bearer ` + your API_SECRET value from .env.local
- **No data**: Make sure you've granted Shortcuts access to Apple Health (Settings → Health → Data Access → Shortcuts)
- **API_SECRET is "placeholder"**: You need to set a real secret. Run: `vercel env rm API_SECRET && echo "my-secret-123" | vercel env add API_SECRET production && vercel --prod`
