# 1. Install dependencies
npm install playwright ts-node typescript

# 2. Download browsers
npx playwright install

# 3. Authenticate into Linear (log in manually, then close browser)
npx playwright codegen --save-storage=auth/linear.json https://linear.app/login

# 4. Run the Linear Create Project workflow
npx ts-node src/linearCreateProject.ts

# 5. Run the Linear Filter Issues workflow
npx ts-node src/linearFilterIssues.ts

# 6. Run the Linear Invite Member workflow (default dummy email)
npx ts-node src/linearInviteMember.ts


