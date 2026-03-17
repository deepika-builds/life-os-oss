# Notion Database Setup

Create ALL databases in your Notion workspace and copy their IDs to `.env.local`.

## How to get a database ID
1. Open the database in Notion
2. Copy the URL — it looks like: `notion.so/<workspace>/<database-id>?v=...`
3. The database ID is the 32-character string before the `?`

## How to create a Notion integration
1. Go to https://www.notion.so/my-integrations
2. Create a new integration called "Life OS"
3. Copy the token to `NOTION_TOKEN` in `.env.local`
4. Share each database with the integration (click ... → Connections → Life OS)

## Databases to create

IMPORTANT: Property names must match EXACTLY as written below (case-sensitive). The code reads/writes using these exact names.

### 1. Food Library

| Property | Type | Options |
|----------|------|---------|
| Name | Title | — |
| Category | Select | Breakfast, Lunch, Dinner, Snack, Beverage |
| Cuisine | Select | South Indian, Andhra, North Indian, Continental, Other |
| Serving Size (g/ml) | Number | — |
| Custom Portion | Rich text | — |
| Calories | Number | — |
| Protein | Number | — |
| Carbs | Number | — |
| Fat | Number | — |
| Fiber | Number | — |
| Sugar | Number | — |
| Saturated Fat | Number | — |
| Iron | Number | — |
| Zinc | Number | — |
| Magnesium | Number | — |
| Calcium | Number | — |
| B12 | Number | — |
| Vitamin D | Number | — |
| Folate | Number | — |
| Potassium | Number | — |
| Sodium | Number | — |
| Frequency | Select | Daily Staple, Regular, Occasional |
| Source | Select | Home-cooked, Restaurant, Packaged |
| Brand | Rich text | — |
| Notes | Rich text | — |

Env var: `NOTION_FOOD_LIBRARY_DB`

### 2. Meal Log Items

| Property | Type | Options |
|----------|------|---------|
| Daily Log | Relation | → Daily Nutrition Log |
| Food Item | Relation | → Food Library |
| Quantity | Number | — |
| Portion Description | Rich text | — |
| Calories | Number | — |
| Protein | Number | — |
| Carbs | Number | — |
| Fat | Number | — |
| Fiber | Number | — |
| Sugar | Number | — |
| Saturated Fat | Number | — |
| Iron | Number | — |
| Zinc | Number | — |
| Magnesium | Number | — |
| Calcium | Number | — |
| B12 | Number | — |
| Vitamin D | Number | — |
| Folate | Number | — |
| Potassium | Number | — |
| Sodium | Number | — |

Env var: `NOTION_MEAL_LOG_ITEMS_DB`

### 3. Daily Nutrition Log

| Property | Type | Options |
|----------|------|---------|
| Date | Date | — |
| Meal Type | Select | Breakfast, Lunch, Dinner, Snack, Whey |
| Input Method | Select | Voice, Image, Quick Log, Manual |
| Calories | Number | — |
| Protein | Number | — |
| Carbs | Number | — |
| Fat | Number | — |
| Fiber | Number | — |
| Sugar | Number | — |
| Saturated Fat | Number | — |
| Iron | Number | — |
| Zinc | Number | — |
| Magnesium | Number | — |
| Calcium | Number | — |
| B12 | Number | — |
| Vitamin D | Number | — |
| Folate | Number | — |
| Potassium | Number | — |
| Sodium | Number | — |
| Hunger Level | Number | — |
| Notes | Rich text | — |

Env var: `NOTION_DAILY_NUTRITION_LOG_DB`

### 4. Health Profile

This database holds a single row with Deepika's current health stats and targets.

| Property | Type | Options |
|----------|------|---------|
| Weight (kg) | Number | — |
| Height (cm) | Number | — |
| Age | Number | — |
| Body Fat % | Number | — |
| Muscle Mass (kg) | Number | — |
| BMR | Number | — |
| TDEE | Number | — |
| Calorie Target | Number | — |
| Protein Target (g) | Number | — |
| Sat Fat Limit (g) | Number | — |
| Step Goal | Number | — |
| Target Weight (kg) | Number | — |
| Target Body Fat % | Number | — |

Env var: `NOTION_HEALTH_PROFILE_DB`

### 5. Blood Reports (Phase 4 — create now, leave empty)

| Property | Type |
|----------|------|
| Date | Date |
| Total Cholesterol | Number |
| HDL | Number |
| LDL | Number |
| Triglycerides | Number |
| Iron | Number |
| B12 | Number |
| Vitamin D | Number |
| Thyroid TSH | Number |
| Fasting Blood Sugar | Number |
| HbA1c | Number |
| Notes | Rich text |

### 6. BCA History (Phase 4 — create now, leave empty)

| Property | Type |
|----------|------|
| Date | Date |
| Weight | Number |
| Body Fat % | Number |
| Muscle Mass | Number |
| Visceral Fat | Number |
| BMR | Number |
| Bone Mass | Number |
| Body Water % | Number |
| Notes | Rich text |

### 7. Fitness Log (Phase 3 — create now, leave empty)

| Property | Type | Options |
|----------|------|---------|
| Date | Date | — |
| Steps | Number | — |
| Active Calories | Number | — |
| Resting Calories | Number | — |
| Total Calories Burned | Number | — |
| Workout Type | Select | Walk, Run, Gym, Yoga, Other |
| Workout Duration | Number | — |
| Avg Heart Rate | Number | — |
| Max Heart Rate | Number | — |
| Move Ring % | Number | — |
| Exercise Ring % | Number | — |
| Stand Ring % | Number | — |
| VO2 Max | Number | — |
| Source | Select | Apple Health, Manual |

### 8. Wellness Log (Phase 3 — create now, leave empty)

| Property | Type | Options |
|----------|------|---------|
| Date | Date | — |
| Time | Rich text | — |
| Mood Score | Select | 1, 2, 3, 4, 5 |
| Mood Tags | Multi-select | Anxious, Energetic, Calm, Foggy, Irritable, Happy, Tired, Focused |
| Journal Entry | Rich text | — |
| Journal Prompt | Rich text | — |
| Meditation Done | Checkbox | — |
| Meditation Duration | Number | — |
| Meditation Type | Select | Guided, Unguided, Breathing |
| Cycle Phase | Select | Menstrual, Follicular, Ovulation, Luteal |

### 9. Skincare Log (Phase 3 — create now, leave empty)

| Property | Type | Options |
|----------|------|---------|
| Date | Date | — |
| AM Done | Checkbox | — |
| AM Products | Multi-select | — |
| PM Done | Checkbox | — |
| PM Products | Multi-select | — |
| Skin Notes | Rich text | — |
| Photo Reference | URL | — |

### 10. Product Inventory (Phase 3 — create now, leave empty)

| Property | Type | Options |
|----------|------|---------|
| Product Name | Title | — |
| Purpose | Select | Cleanser, Toner, Serum, Moisturizer, Sunscreen, Treatment |
| Routine | Select | AM, PM, Both |
| Started Date | Date | — |
| Expires | Date | — |
| Status | Select | Active, Finished, Discontinued |
| Notes | Rich text | — |

### 11. Cycle Tracker (Phase 4 — create now, leave empty)

| Property | Type | Options |
|----------|------|---------|
| Cycle Number | Number | — |
| Period Start | Date | — |
| Period End | Date | — |
| Period Length | Number | — |
| Cycle Length | Number | — |
| Current Phase | Select | Menstrual, Follicular, Ovulation, Luteal |
| Symptoms | Multi-select | Cramps, Bloating, Headache, Fatigue, Breast tenderness, Acne |
| Mood | Select | 1, 2, 3, 4, 5 |
| Energy | Select | 1, 2, 3, 4, 5 |
| Notes | Rich text | — |

### 12. Meal Plans (Phase 2 — create now, leave empty)

| Property | Type | Options |
|----------|------|---------|
| Week | Date | — |
| Day | Select | Mon, Tue, Wed, Thu, Fri, Sat, Sun |
| Meal Slot | Select | Breakfast, Lunch, Dinner, Snack |
| Planned Items | Relation | → Food Library |
| For Whom | Multi-select | Deepika, Husband, Both |
| Deepika Portion | Number | — |
| Calories Deepika | Number | — |
| Prep Notes | Rich text | — |
| Grocery Items | Relation | → Grocery List |

### 13. Grocery List (Phase 2 — create now, leave empty)

| Property | Type | Options |
|----------|------|---------|
| Item | Title | — |
| Quantity | Number | — |
| Unit | Select | kg, g, L, ml, pieces, pack |
| Category | Select | Produce, Dairy, Grains, Protein, Spices, Packaged, Other |
| Swiggy Status | Select | Not Added, In Cart, Ordered, Delivered |
| Linked Meal Plan | Relation | → Meal Plans |
| Recurring | Checkbox | — |

---

## `.env.local` template

```
NOTION_TOKEN=secret_xxxxx

# Phase 1 databases (required now)
NOTION_FOOD_LIBRARY_DB=
NOTION_MEAL_LOG_ITEMS_DB=
NOTION_DAILY_NUTRITION_LOG_DB=
NOTION_HEALTH_PROFILE_DB=

# Phase 2-4 databases (add IDs when implementing those phases)
# NOTION_BLOOD_REPORTS_DB=
# NOTION_BCA_HISTORY_DB=
# NOTION_FITNESS_LOG_DB=
# NOTION_WELLNESS_LOG_DB=
# NOTION_SKINCARE_LOG_DB=
# NOTION_PRODUCT_INVENTORY_DB=
# NOTION_CYCLE_TRACKER_DB=
# NOTION_MEAL_PLANS_DB=
# NOTION_GROCERY_LIST_DB=

ANTHROPIC_API_KEY=sk-ant-xxxxx
API_SECRET=your-random-secret-for-external-api-calls
NEXT_PUBLIC_PIN=1234
```

After creating all databases, fill in the Phase 1 database IDs and share each database with the "Life OS" integration.
