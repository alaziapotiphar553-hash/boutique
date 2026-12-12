// =========================================================================
// Configuration Firebase — TECH NDJAMENA
// Remplacez les valeurs ci-dessous par celles de votre projet Firebase.
// Console Firebase → Paramètres du projet → Vos applications (Web)
// =========================================================================

const firebaseConfig = {
  apiKey: "AIzaSyAi_XlNjpdCWaoMgWBfQytAO7feQgypV7o",
  authDomain: "tech-ndjamena.firebaseapp.com",
  projectId: "tech-ndjamena",
  storageBucket: "tech-ndjamena.firebasestorage.app",
  messagingSenderId: "1027400759325",
  appId: "1:1027400759325:web:cf8cb141fc7ac4cc0feef4"
};

const firebaseConfigured = !Object.values(firebaseConfig).some(value =>
  typeof value === "string" && (value.includes("VOTRE_") || value.includes("VOTRE_PROJET"))
);

let auth = null;
let db = null;

if (firebaseConfigured) {
  firebase.initializeApp(firebaseConfig);
  auth = firebase.auth();
  db = firebase.firestore();
}