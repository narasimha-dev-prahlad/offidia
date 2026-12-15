// ---- Firebase 프로젝트 설정 (Offidia) ---------------------------------------------------
// 공개 클라이언트 설정이다(비밀 아님). FCM 푸시 등록(fcm-push.js)이 쓴다.
// VAPID 공개키는 Firebase Console 프로젝트 설정 → Cloud Messaging → Web Push certificates에서 생성했다.
const FCM_CONFIG = {
  apiKey: 'AIzaSyAOGMu7Xw2kARIn5btKdiuvXzK0f1ZKgLs',
  authDomain: 'offidia-notes.firebaseapp.com',
  projectId: 'offidia-notes',
  storageBucket: 'offidia-notes.firebasestorage.app',
  messagingSenderId: '630476566040',
  appId: '1:630476566040:web:6f86daf7d22b1dd18a1d6d',
  measurementId: 'G-N3B0B3M76H',
  vapidKey: 'BHa9RUyw_JZaB3ZENRIOsA8VQGGDW4je0p7fFvesIxqDUKhU6vh2cYGkmTDsPuzbxCSmLWkQKcG-N9EdVltdVlY',
}
