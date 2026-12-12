# PR Portal setup

Upload the contents of this folder to the existing GitHub Pages repository (not the outer folder). Only index.html, styles.css and the new pr-portal folder are needed for the update.

1. Create a Firebase project and register a web app. Copy its configuration into pr-portal/firebase-config.js. Never put service account keys or passwords in GitHub.
2. Enable Email/Password in Authentication. Add your GitHub Pages hostname to Authentication authorized domains. Create an account per college using lowercase USERID@chakrawyuha.example and a unique strong password. Create an admin account the same way.
3. Create Firestore in production mode. Publish pr-portal/firestore.rules (merge with existing rules if sharing a project). Ensure no overlapping permissive rules expose these collections.
4. In Firestore create admins/{admin auth UID} with any field e.g. enabled: true. Only trusted project owners should create admin documents.
5. For each college create privateColleges/{college auth UID} with name (string), ccCode (string), points (integer >= 0). Create collegeRanks/{same UID} with name, ccCode, rank (integer >= 1), calculated from initial points.
6. Create control/ranking with uids (array of every college auth UID) and version (integer 0). Maximum 240 colleges. Equal points share competition rank. Keep roster synchronized when adding colleges.
7. Log in as admin using ADMIN (if account is admin@chakrawyuha.example). Enter positive or negative points to update ranks atomically. Test with two college accounts: each should see only its own rank, and direct database access to privateColleges and other collegeRanks must fail.

Firebase is not configured or live-tested in this package. The admin panel does not create accounts or import Excel; use Firebase Console for initial provisioning.
