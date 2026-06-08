// ====================== ES MODULE IMPORTS (MUST BE FIRST) ======================
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import {
    getAuth,
    signInWithEmailAndPassword,
    createUserWithEmailAndPassword,
    onAuthStateChanged,
    signOut,
    updatePassword,
    EmailAuthProvider,
    reauthenticateWithCredential,
    GoogleAuthProvider,
    signInWithPopup,
    sendPasswordResetEmail
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import {
    getFirestore,
    doc,
    onSnapshot,
    updateDoc,
    setDoc,
    arrayUnion,
    deleteField,
    getDoc
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";

// ====================== FIREBASE CONFIG ======================
const firebaseConfig = {
    apiKey: "AIzaSyAjJpK-3eNIXFM7V7dWLJhWua5T3fF3_2E",
    authDomain: "user-store-srt.firebaseapp.com",
    projectId: "user-store-srt",
    storageBucket: "user-store-srt.firebasestorage.app",
    messagingSenderId: "932714544224",
    appId: "1:932714544224:web:7ecaecb707b59b3b7d1705"
};

// ====================== TELEGRAM CONFIG ======================
const TELEGRAM_BOT_TOKEN = "8505665433:AAHdpHN4TK9K__4CpBKWK4lwfNenm8A8kP4";
const TELEGRAM_CHAT_ID   = "7803388596";

// ====================== YOUR ESEWA QR NUMBER ======================
const ESEWA_DISPLAY_NUMBER = "9827260865";

// ====================== APP INIT ======================
const app  = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db   = getFirestore(app);

const googleProvider = new GoogleAuthProvider();

// ====================== GOOGLE SIGN-IN ======================
window.handleGoogleSignIn = async () => {
    try {
        const result = await signInWithPopup(auth, googleProvider);
        const user = result.user;
        // Ensure user doc exists in Firestore
        const userRef = doc(db, "users", user.uid);
        const snap = await getDoc(userRef);
        if (!snap.exists()) {
            await setDoc(userRef, {
                history: [],
                adminMessage: "Welcome! Pay via eSewa and submit your transaction ID to get your key 🔑",
                requestStatus: "Active"
            }, { merge: true });
        }
        showToast("Signed in with Google! ✅", "success");
    } catch (err) {
        if (err.code !== 'auth/popup-closed-by-user') {
            showToast("Google Sign-In failed: " + err.message, "error");
        }
    }
};

// ====================== FORGOT PASSWORD ======================
window.handleForgotPassword = async () => {
    const email = document.getElementById('loginEmail').value.trim()
                || document.getElementById('regEmail').value.trim();
    if (!email) {
        return showToast("Enter your email above first, then tap Forgot Password", "error");
    }
    try {
        await sendPasswordResetEmail(auth, email);
        showToast("✅ Password reset email sent! Check your inbox.", "success");
    } catch (err) {
        if (err.code === 'auth/user-not-found') {
            showToast("No account found with that email.", "error");
        } else {
            showToast("Failed: " + err.message, "error");
        }
    }
};

let currentUID       = null;
let currentUserEmail = null;
let realtimeListener = null;
let purchaseData     = null;

// ====================== CLOUDFLARE TURNSTILE STATE ======================
// All token variables live here in the module so ALL handlers share one scope.
// Widget IDs for explicit render/reset via turnstile.render() / turnstile.reset()
let cfTokenLogin    = null;
let cfTokenSignup   = null;
let cfTokenPayment  = null;
let cfWidgetLogin   = null;   // widget ID returned by turnstile.render()
let cfWidgetSignup  = null;
let cfWidgetPayment = null;

// Callbacks called by Cloudflare Turnstile (must be on window)
window.onLoginVerified = function(token) {
    cfTokenLogin = token;
    const s = document.getElementById('cfLoginStatus');
    s.className = 'cf-status verified';
    s.innerHTML = '<i class="fas fa-check-circle"></i> Human verified — you may proceed';
};
window.onLoginExpired = function() {
    cfTokenLogin = null;
    const s = document.getElementById('cfLoginStatus');
    s.className = 'cf-status pending';
    s.innerHTML = '<i class="fas fa-shield-alt"></i> Verification expired — please redo';
};
window.onLoginError = function() {
    cfTokenLogin = null;
    const s = document.getElementById('cfLoginStatus');
    s.className = 'cf-status failed';
    s.innerHTML = '<i class="fas fa-times-circle"></i> Verification failed — try again';
};

window.onSignupVerified = function(token) {
    cfTokenSignup = token;
    const s = document.getElementById('cfSignupStatus');
    s.className = 'cf-status verified';
    s.innerHTML = '<i class="fas fa-check-circle"></i> Human verified — you may proceed';
};
window.onSignupExpired = function() {
    cfTokenSignup = null;
    const s = document.getElementById('cfSignupStatus');
    s.className = 'cf-status pending';
    s.innerHTML = '<i class="fas fa-shield-alt"></i> Verification expired — please redo';
};
window.onSignupError = function() {
    cfTokenSignup = null;
    const s = document.getElementById('cfSignupStatus');
    s.className = 'cf-status failed';
    s.innerHTML = '<i class="fas fa-times-circle"></i> Verification failed — try again';
};

window.onPaymentVerified = function(token) {
    cfTokenPayment = token;
    const s = document.getElementById('cfPaymentStatus');
    s.className = 'cf-status verified';
    s.innerHTML = '<i class="fas fa-check-circle"></i> Verified — you can now submit your order';
    const btn = document.getElementById('verifyPayBtn');
    if (btn) btn.style.boxShadow = '0 4px 20px rgba(0,232,122,0.4)';
};
window.onPaymentExpired = function() {
    cfTokenPayment = null;
    const s = document.getElementById('cfPaymentStatus');
    s.className = 'cf-status pending';
    s.innerHTML = '<i class="fas fa-shield-alt"></i> Verification expired — please redo';
};
window.onPaymentError = function() {
    cfTokenPayment = null;
    const s = document.getElementById('cfPaymentStatus');
    s.className = 'cf-status failed';
    s.innerHTML = '<i class="fas fa-times-circle"></i> Verification failed — try again';
};

// ====================== RENDER TURNSTILE WIDGETS ======================
// Auth widgets (login/signup) are always in the DOM — render them once
// after Turnstile script is ready.
function initAuthTurnstileWidgets() {
    if (!window.turnstile) {
        // Retry until Turnstile script has loaded
        setTimeout(initAuthTurnstileWidgets, 300);
        return;
    }
    const loginEl  = document.getElementById('cfLoginWidget');
    const signupEl = document.getElementById('cfSignupWidget');

    if (loginEl && cfWidgetLogin === null) {
        // Clear any auto-rendered widget first
        loginEl.innerHTML = '';
        cfWidgetLogin = window.turnstile.render(loginEl, {
            sitekey: '0x4AAAAAADgSv0fKYVjwT1Q_',
            theme: 'dark',
            callback:         window.onLoginVerified,
            'expired-callback': window.onLoginExpired,
            'error-callback':   window.onLoginError,
        });
    }
    if (signupEl && cfWidgetSignup === null) {
        signupEl.innerHTML = '';
        cfWidgetSignup = window.turnstile.render(signupEl, {
            sitekey: '0x4AAAAAADgSv0fKYVjwT1Q_',
            theme: 'dark',
            callback:         window.onSignupVerified,
            'expired-callback': window.onSignupExpired,
            'error-callback':   window.onSignupError,
        });
    }
}

// Payment widget lives inside a hidden modal and must be rendered fresh
// each time step 3 opens (Turnstile won't auto-render inside hidden elements).
function renderPaymentWidget() {
    const el = document.getElementById('cfPaymentWidget');
    if (!el) return;

    // Remove any previous widget
    if (cfWidgetPayment !== null && window.turnstile) {
        try { window.turnstile.remove(cfWidgetPayment); } catch(e) {}
        cfWidgetPayment = null;
    }
    el.innerHTML = '';

    if (!window.turnstile) {
        el.innerHTML = '<p style="color:#ffb020;font-size:12px;">Loading verification widget…</p>';
        setTimeout(renderPaymentWidget, 500);
        return;
    }

    cfWidgetPayment = window.turnstile.render(el, {
        sitekey: '0x4AAAAAADgSv0fKYVjwT1Q_',
        theme: 'dark',
        callback:         window.onPaymentVerified,
        'expired-callback': window.onPaymentExpired,
        'error-callback':   window.onPaymentError,
    });

    // Reset status badge
    const s = document.getElementById('cfPaymentStatus');
    if (s) {
        s.className = 'cf-status pending';
        s.innerHTML = '<i class="fas fa-shield-alt"></i> Complete verification to submit';
    }
    const btn = document.getElementById('verifyPayBtn');
    if (btn) btn.style.boxShadow = '';
}

// Kick off auth widget init on load
document.addEventListener('DOMContentLoaded', initAuthTurnstileWidgets);
// Also try immediately in case DOMContentLoaded already fired
initAuthTurnstileWidgets();

// ====================== AUTH STATE ======================
onAuthStateChanged(auth, (user) => {
    if (user) {
        currentUID       = user.uid;
        currentUserEmail = user.email;
        document.getElementById('displayEmail').innerText = user.email || "User";
        showMainUI('storeUI');
        startSync(user.uid);
        startTime();
    } else {
        if (realtimeListener) realtimeListener();
        currentUID       = null;
        currentUserEmail = null;
        purchaseData     = null;
        showMainUI('authSection');
        // Re-init auth widgets when going back to auth screen
        cfTokenLogin  = null;
        cfTokenSignup = null;
        setTimeout(initAuthTurnstileWidgets, 200);
    }
});

// ====================== AUTH ACTIONS WITH TURNSTILE ======================
document.getElementById('loginBtn').onclick = async () => {
    const email = document.getElementById('loginEmail').value.trim();
    const pass  = document.getElementById('loginPass').value;
    if (!email || !pass) return showToast("Please enter email and password", "error");

    if (!cfTokenLogin) {
        return showToast("⚠️ Please complete the human verification first!", "error");
    }

    try {
        await signInWithEmailAndPassword(auth, email, pass);
        cfTokenLogin = null;
    } catch (err) {
        showToast("Login Failed: " + err.message, "error");
        cfTokenLogin = null;
        if (window.turnstile && cfWidgetLogin !== null) {
            window.turnstile.reset(cfWidgetLogin);
        }
    }
};

document.getElementById('signupBtn').onclick = async () => {
    const email = document.getElementById('regEmail').value.trim();
    const pass  = document.getElementById('regPass').value;
    if (!email || !pass) return showToast("Please fill all fields", "error");
    if (pass.length < 6) return showToast("Password must be at least 6 characters", "error");

    if (!cfTokenSignup) {
        return showToast("⚠️ Please complete the human verification first!", "error");
    }

    try {
        await createUserWithEmailAndPassword(auth, email, pass);
        showToast("Account created successfully!", "success");
        cfTokenSignup = null;
    } catch (err) {
        showToast("Signup Failed: " + err.message, "error");
        cfTokenSignup = null;
        if (window.turnstile && cfWidgetSignup !== null) {
            window.turnstile.reset(cfWidgetSignup);
        }
    }
};

window.handleLogout = () => signOut(auth);

// ====================== SIDE MENU ======================
const menuBtn     = document.getElementById('menuBtn');
const sideDrawer  = document.getElementById('sideDrawer');
const menuOverlay = document.getElementById('menuOverlay');

const toggleMenu = () => {
    if (document.body.classList.contains('desktop-mode')) return;
    const isOpen = sideDrawer.classList.toggle('active');
    menuBtn.classList.toggle('active');
    menuOverlay.style.display = isOpen ? 'block' : 'none';
};
menuBtn.onclick     = toggleMenu;
menuOverlay.onclick = toggleMenu;

function closeMenu() {
    sideDrawer.classList.remove('active');
    menuBtn.classList.remove('active');
    menuOverlay.style.display = 'none';
}

// ====================== PROFILE ======================
window.saveProfile = async () => {
    const name  = document.getElementById('profileName').value.trim();
    const phone = document.getElementById('profilePhone').value.trim();
    if (!name || !phone) return showToast("Please fill both fields", "error");
    if (!currentUID) return showToast("Not logged in", "error");
    try {
        await updateDoc(doc(db, "users", currentUID), { profileName: name, profilePhone: phone });
        showToast("Profile saved!", "success");
        closeModals();
    } catch (e) {
        showToast("Failed: " + e.message, "error");
    }
};

function loadProfileToModal(data) {
    if (data.profileName)  document.getElementById('profileName').value  = data.profileName;
    if (data.profilePhone) document.getElementById('profilePhone').value = data.profilePhone;
}

// ====================== REAL-TIME SYNC ======================
function startSync(uid) {
    const userRef = doc(db, "users", uid);
    realtimeListener = onSnapshot(userRef, (snap) => {
        if (!snap.exists()) {
            setDoc(userRef, {
                history: [],
                adminMessage: "Welcome! Pay via eSewa and submit your transaction ID to get your key 🔑",
                requestStatus: "Active"
            }, { merge: true });
            return;
        }
        const data = snap.data();

        const statusEl  = document.getElementById('userStatus');
        const statusDot = document.querySelector('.status-dot');
        statusEl.innerText = data.requestStatus || "Active";
        const status = (data.requestStatus || "Active").toLowerCase();
        if      (status.includes("approved") || status === "active") statusDot.style.background = "#00e87a";
        else if (status.includes("pending"))                          statusDot.style.background = "#ffb020";
        else if (status.includes("reject") || status.includes("ban")) statusDot.style.background = "#ff3b5c";
        else                                                           statusDot.style.background = "#00e87a";

        document.getElementById('adminMsg').innerText = data.adminMessage || "No messages.";
        renderHistory(data.history || []);
        loadProfileToModal(data);
        checkForNewKey(data.history || []);
    });
}

let lastKeyCount = 0;
function checkForNewKey(history) {
    const keysDelivered = history.filter(h => h.key && h.status === 'SUCCESS');
    if (keysDelivered.length > lastKeyCount && lastKeyCount !== 0) {
        const newest = keysDelivered[keysDelivered.length - 1];
        showKeyDelivered(newest.key, newest.item || 'Your product');
    }
    lastKeyCount = keysDelivered.length;
}

// ====================== HISTORY ======================
function renderHistory(history) {
    const container = document.getElementById('historyList');
    if (!history || history.length === 0) {
        container.innerHTML = `<p class="empty-msg">No orders yet.</p>`;
        return;
    }
    container.innerHTML = history.slice().reverse().map(item => `
        <div class="history-item">
            <small>${item.date || ''}</small>
            <p>${item.msg || item}</p>
            ${item.status === 'PENDING_APPROVAL'
                ? `<div class="pending-badge">⏳ Waiting for admin approval</div>`
                : ''}
            ${item.key ? `
            <div class="key-display">
                <i class="fas fa-key"></i>
                <span class="key-text">${item.key}</span>
                <button class="key-copy-inline" onclick="copyKey('${item.key}')">
                    <i class="fas fa-copy"></i>
                </button>
            </div>` : ''}
        </div>
    `).join('');
}

window.confirmDeleteHistory = () => document.getElementById('deleteWarning').classList.remove('hidden');
window.hideDeleteWarning    = () => document.getElementById('deleteWarning').classList.add('hidden');

window.processHistoryDelete = async () => {
    if (!currentUID) return;
    try {
        await updateDoc(doc(db, "users", currentUID), { history: deleteField() });
        hideDeleteWarning();
        closeModals();
        showToast("History cleared!", "success");
    } catch (e) {
        showToast("Failed to clear history", "error");
    }
};

// ====================== PASSWORD UPDATE ======================
window.processPassUpdate = async () => {
    const oldP = document.getElementById('oldPass').value.trim();
    const newP = document.getElementById('newPass').value.trim();
    const user = auth.currentUser;
    if (!oldP || !newP)   return showToast("Please fill both fields", "error");
    if (newP.length < 6)  return showToast("Min 6 characters", "error");
    try {
        const credential = EmailAuthProvider.credential(user.email, oldP);
        await reauthenticateWithCredential(user, credential);
        await updatePassword(user, newP);
        showToast("Password updated!", "success");
        closeModals();
        document.getElementById('oldPass').value = '';
        document.getElementById('newPass').value = '';
    } catch (error) {
        showToast(error.code === 'auth/wrong-password' ? "Wrong current password!" : "Failed: " + error.message, "error");
    }
};

// ====================== PRODUCT SELECTION ======================
window.togglePrices = (id) => {
    const section = document.getElementById(id);
    if (!section) return;
    section.classList.toggle('hidden');
    if (navigator.vibrate) navigator.vibrate(10);
};

window.selectItem = (el, name, price) => {
    document.querySelectorAll('.price-item').forEach(c => c.classList.remove('active'));
    el.classList.add('active');
    purchaseData = { name, price, selectedAt: new Date().toLocaleString('en-US', { timeZone: 'Asia/Kathmandu' }) };
    const buyBtn = el.closest('.price-list').querySelector('.buy-btn');
    if (buyBtn) buyBtn.classList.remove('hidden');
    if (navigator.vibrate) navigator.vibrate(15);
};

// ====================== CHECKOUT — STEP 1 ======================
window.startCheckout = () => {
    if (!purchaseData) return showToast("Please select a product first!", "error");
    openModal('checkoutModal');

    document.getElementById('orderSummaryBox').innerHTML = `
        <span class="item-name">${purchaseData.name}</span>
        <span class="item-price">Rs ${purchaseData.price}</span>
    `;

    if (currentUID) {
        getDoc(doc(db, "users", currentUID)).then(snap => {
            if (!snap.exists()) return;
            const data = snap.data();
            if (data.profileName)  document.getElementById('payName').value = data.profileName;
            if (data.profilePhone) document.getElementById('payWA').value   = data.profilePhone;
            const note = document.getElementById('autofillNote');
            if (data.profileName || data.profilePhone) {
                note.innerHTML = '<i class="fas fa-check-circle"></i> Auto-filled from profile';
            } else {
                note.innerHTML = '<i class="fas fa-info-circle" style="color:var(--text3)"></i> <span style="color:var(--text3)">Set profile to auto-fill next time</span>';
            }
        });
    }

    showStep(1);
};

// ====================== CHECKOUT — STEP 2 ======================
window.showQR = () => {
    const name = document.getElementById('payName').value.trim();
    const wa   = document.getElementById('payWA').value.trim();
    if (!name || !wa) return showToast("Please enter your Name and WhatsApp!", "error");

    document.getElementById('esewaAmount').textContent   = `Rs ${purchaseData.price}`;
    document.getElementById('esewaMerchant').textContent = ESEWA_DISPLAY_NUMBER;

    showStep(2);

    let sec = 15;
    const btn = document.getElementById('finalPayBtn');
    btn.disabled = true;
    btn.classList.add('disabled');
    document.getElementById('timerSec').innerText = sec;

    const clock = setInterval(() => {
        sec--;
        document.getElementById('timerSec').innerText = sec;
        if (sec <= 0) {
            clearInterval(clock);
            btn.disabled = false;
            btn.classList.remove('disabled');
        }
    }, 1000);
};

// ====================== CHECKOUT — STEP 3 ======================
window.showVerifyStep = () => {
    document.getElementById('esewaTransCode').value = '';
    document.getElementById('esewaUserId').value    = '';

    const waVal = document.getElementById('payWA').value.trim();
    if (waVal) document.getElementById('esewaUserId').value = waVal;

    // Reset token then render a fresh widget (step 3 was hidden, widget won't auto-render)
    cfTokenPayment = null;
    showStep(3);
    // Small delay ensures the element is visible before Turnstile renders into it
    setTimeout(renderPaymentWidget, 50);
};

function showStep(n) {
    ['checkoutStep1','checkoutStep2','checkoutStep3'].forEach((id, i) => {
        document.getElementById(id).classList.toggle('hidden', i + 1 !== n);
    });
}

// ====================== SUBMIT ORDER WITH TURNSTILE CHECK ======================
window.submitOrder = async () => {
    if (!currentUID)   return showToast("Please login again.", "error");
    if (!purchaseData) return showToast("No item selected!", "error");

    if (!cfTokenPayment) {
        return showToast("⚠️ Please complete the human verification before submitting!", "error");
    }

    const esewaId = document.getElementById('esewaUserId').value.trim();
    const txCode  = document.getElementById('esewaTransCode').value.trim().toUpperCase();

    if (!txCode)  return showToast("Enter your eSewa transaction ID!", "error");
    if (!esewaId) return showToast("Enter your eSewa ID (phone/email)!", "error");

    const submitBtn = document.getElementById('verifyPayBtn');
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> <span>SUBMITTING...</span>';

    // Check for duplicate transaction code
    try {
        const userSnap = await getDoc(doc(db, "users", currentUID));
        if (userSnap.exists()) {
            const existing = (userSnap.data().history || []);
            const duplicate = existing.some(h => h.txCode && h.txCode.toUpperCase() === txCode);
            if (duplicate) {
                showToast("This transaction ID was already submitted!", "error");
                resetSubmitBtn(submitBtn);
                return;
            }
        }
    } catch (e) { /* continue */ }

    const name   = document.getElementById('payName').value.trim();
    const waNum  = document.getElementById('payWA').value.trim();
    const date   = getDate();

    // 1. Save pending order to Firebase
    try {
        await updateDoc(doc(db, "users", currentUID), {
            requestStatus: "Key Pending",
            history: arrayUnion({
                date,
                uid:    currentUID,
                email:  currentUserEmail,
                msg:    `⏳ PENDING: ${purchaseData.name} — Rs ${purchaseData.price} — TX: ${txCode}`,
                item:   purchaseData.name,
                price:  purchaseData.price,
                txCode, esewaId,
                name,   waNum,
                status: 'PENDING_APPROVAL',
                cfVerified: true
            })
        });
    } catch (e) {
        showToast("Failed to save order: " + e.message, "error");
        resetSubmitBtn(submitBtn);
        return;
    }

    // 2. Send Telegram notification
    const tgMessage =
`🔔 *NEW PAYMENT RECEIVED*
✅ *CF Turnstile: VERIFIED* (bot-protected)

🛍 *Product:* ${purchaseData.name}
💰 *Amount:* Rs ${purchaseData.price}
📋 *TX Code:* \`${txCode}\`
📱 *eSewa ID:* ${esewaId}

👤 *Customer:*
  Name: ${name}
  WhatsApp: ${waNum}
  Email: ${currentUserEmail}
  UID: \`${currentUID}\`

📅 ${date}

➡️ Go to Admin Panel to verify & deliver key.`;

    try {
        const workerUrl = "https://srtx-telegram-bot.srtxcheats.workers.dev";
        await fetch(workerUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: tgMessage })
        });
    } catch (e) {
        console.warn("Telegram notify failed:", e.message);
    }

    cfTokenPayment = null;

    // 3. Show success screen
    closeModals();
    showOrderSubmitted(txCode);
    resetAfterPurchase();
};

function showOrderSubmitted(txCode) {
    const popup   = document.getElementById('autoPopup');
    const msgArea = document.getElementById('popupMsg');
    if (!popup || !msgArea) return;

    msgArea.innerHTML = `
        <div class="popup-status status-pending">⏳ ORDER SUBMITTED!</div>
        <p style="font-size:13px;margin:10px 0;color:var(--text2)">Your payment is being verified by admin.</p>
        <div style="background:#0d1220;border:1px solid #ffb02033;border-radius:8px;padding:10px;margin:10px 0;">
            <p style="font-size:11px;color:var(--text3);margin:0 0 4px 0;">TRANSACTION ID</p>
            <p style="font-size:14px;color:#ffb020;font-weight:700;margin:0;">${txCode}</p>
        </div>
        <div style="background:#0d1220;border:1px solid rgba(0,232,122,0.2);border-radius:8px;padding:8px 10px;margin:6px 0;display:flex;align-items:center;gap:8px;justify-content:center;">
            <i class="fab fa-cloudflare" style="color:#ff6400;font-size:14px;"></i>
            <span style="font-size:11px;color:var(--green);font-weight:600;">Cloudflare verified ✓</span>
        </div>
        <p style="font-size:11px;color:var(--text3);margin-top:8px;">
            ✅ You'll receive your key in Order History once approved.<br>
            Usually within a few minutes during service hours (8AM–10PM).
        </p>
    `;
    popup.classList.remove('hidden');
    if (navigator.vibrate) navigator.vibrate([100, 50, 100]);
}

function resetAfterPurchase() {
    purchaseData = null;
    document.querySelectorAll('.price-item').forEach(c => c.classList.remove('active'));
    document.querySelectorAll('.buy-btn').forEach(b => b.classList.add('hidden'));
    document.getElementById('payName').value = '';
    document.getElementById('payWA').value   = '';
}

function resetSubmitBtn(btn) {
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-paper-plane"></i> <span>SUBMIT ORDER</span>';
}

// ====================== DATE HELPER ======================
function getDate() {
    return new Date().toLocaleString('en-US', {
        timeZone: 'Asia/Kathmandu', hour12: true,
        hour: '2-digit', minute: '2-digit',
        year: 'numeric', month: 'short', day: 'numeric'
    });
}

// ====================== UI HELPERS ======================
window.toggleAuth = (mode) => {
    document.getElementById('loginBox').classList.toggle('hidden', mode === 'signup');
    document.getElementById('signupBox').classList.toggle('hidden', mode === 'login');
    // Reset local token variables (not window.cfToken* — those don't exist here)
    cfTokenLogin  = null;
    cfTokenSignup = null;
};

function showMainUI(id) {
    document.getElementById('authSection').classList.add('hidden');
    document.getElementById('storeUI').classList.add('hidden');
    document.getElementById(id).classList.remove('hidden');
}

window.openModal = (id) => {
    document.getElementById('modalOverlay').classList.remove('hidden');
    document.querySelectorAll('.modal').forEach(m => m.classList.add('hidden'));
    const modal = document.getElementById(id);
    if (modal) modal.classList.remove('hidden');
    closeMenu();
    if (id === 'profileModal' && currentUID) {
        getDoc(doc(db, "users", currentUID)).then(snap => {
            if (snap.exists()) loadProfileToModal(snap.data());
        });
    }
};

window.closeModals = () => {
    document.getElementById('modalOverlay').classList.add('hidden');
    // Clean up payment widget when modal closes
    if (cfWidgetPayment !== null && window.turnstile) {
        try { window.turnstile.remove(cfWidgetPayment); } catch(e) {}
        cfWidgetPayment = null;
    }
    cfTokenPayment = null;
};

// ====================== LIVE CLOCK ======================
function startTime() {
    const tick = () => {
        const timeEl = document.getElementById('currentTime');
        if (timeEl) timeEl.innerText = new Date().toLocaleTimeString('en-IN');
    };
    tick();
    setInterval(tick, 1000);
}

// ====================== KEY DELIVERED POPUP ======================
function showKeyDelivered(key, productName) {
    const popup   = document.getElementById('autoPopup');
    const msgArea = document.getElementById('popupMsg');
    if (!popup || !msgArea) return;

    const safeKey = key.replace(/'/g, "\\'");
    msgArea.innerHTML = `
        <div class="popup-status status-approved">🔑 KEY DELIVERED!</div>
        <p style="font-size:12px;margin-bottom:12px;color:var(--text2)">${productName}</p>
        <div class="key-display-popup">
            <i class="fas fa-key"></i>
            <span>${key}</span>
        </div>
        <button onclick="copyKey('${safeKey}')" class="copy-key-btn">
            <i class="fas fa-copy"></i> COPY KEY
        </button>
        <p style="font-size:11px;color:var(--text3);margin-top:12px;">
            ✅ Also saved in Order History
        </p>
    `;
    popup.classList.remove('hidden');
    if (navigator.vibrate) navigator.vibrate([100, 50, 100, 50, 200]);
}

window.copyKey = (key) => {
    navigator.clipboard.writeText(key)
        .then(() => showToast("Key copied! 🔑", "success"))
        .catch(() => {
            const el = document.createElement('textarea');
            el.value = key;
            document.body.appendChild(el);
            el.select();
            document.execCommand('copy');
            document.body.removeChild(el);
            showToast("Key copied!", "success");
        });
    if (navigator.vibrate) navigator.vibrate(30);
};

// ====================== TOAST ======================
function showToast(message, type = "info") {
    const existing = document.getElementById('srt-toast');
    if (existing) existing.remove();

    const toast = document.createElement('div');
    toast.id = 'srt-toast';
    const color = type === 'success' ? '#00e87a' : type === 'error' ? '#ff3b5c' : '#00c8ff';
    toast.style.cssText = `
        position:fixed;bottom:32px;left:50%;
        transform:translateX(-50%) translateY(20px);
        background:#0d1220;color:${color};
        border:1px solid ${color}33;border-radius:10px;
        padding:13px 22px;font-family:'Rajdhani',sans-serif;
        font-size:14px;font-weight:600;letter-spacing:0.3px;
        z-index:99999;box-shadow:0 8px 30px rgba(0,0,0,0.5);
        max-width:320px;text-align:center;opacity:0;
        transition:all 0.3s cubic-bezier(0.4,0,0.2,1);pointer-events:none;
    `;
    toast.innerText = message;
    document.body.appendChild(toast);
    requestAnimationFrame(() => {
        toast.style.opacity = '1';
        toast.style.transform = 'translateX(-50%) translateY(0)';
    });
    setTimeout(() => {
        toast.style.opacity = '0';
        toast.style.transform = 'translateX(-50%) translateY(10px)';
        setTimeout(() => toast.remove(), 300);
    }, 4000);
}
