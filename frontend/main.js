import { initializeApp } from "https://www.gstatic.com/firebasejs/12.7.0/firebase-app.js";
import { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged } 
from "https://www.gstatic.com/firebasejs/12.7.0/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyCkB-6Nxpgpow8q08fw88ohVClyoUT9NLI",
  authDomain: "mail-login-1030b.firebaseapp.com",
  projectId: "mail-login-1030b",
  appId: "1:961100808110:web:c32b441e5a61396569523f"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const provider = new GoogleAuthProvider();

// Configure provider to prompt for account selection
provider.setCustomParameters({
  prompt: 'select_account'  // This forces account selection
});

// Google Sign-In button
const googleLogin = document.getElementById("google-login-btn");

googleLogin.addEventListener("click", async () => {
  try {
    const result = await signInWithPopup(auth, provider);
    const user = result.user;
    
    console.log('Firebase user signed in:', user);
    
    // Send Firebase token to backend for verification and user creation/login
    const idToken = await user.getIdToken();
    
    const response = await fetch('/api/auth/firebase-signin', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        idToken: idToken,
        email: user.email,
        name: user.displayName,
        photoURL: user.photoURL
      })
    });
    
    const data = await response.json();
    
    if (response.ok) {
      // Store token and user data from your backend
      localStorage.setItem('authToken', data.token);
      localStorage.setItem('user', JSON.stringify(data.user));
      
      // Redirect to appropriate dashboard
      if (data.user.role === 'admin') {
        window.location.href = '/admin/dashboard.html';
      } else {
        window.location.href = '/user/dashboard.html';
      }
    } else {
      alert(data.error || 'Login failed');
    }
    
  } catch (error) {
    console.error('Google Sign-In error:', error);
    alert(error.message);
  }
});

// Check if user is already signed in with Firebase (but don't auto-redirect)
onAuthStateChanged(auth, async (user) => {
  if (user) {
    console.log('User already signed in with Firebase:', user.email);
    console.log('Click "Sign in with Google" to continue with this account or choose a different one');
    
    // Don't auto-redirect - let user click the button to choose
    // This allows account selection
  } else {
    console.log('No user signed in with Firebase');
  }
});
