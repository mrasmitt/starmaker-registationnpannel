let appConfig = {
  examFee: 30,
  razorpayEnabled: false,
  razorpayKeyId: null,
  whatsappAutoEnabled: false,
};

let currentRegistration = null;

const formSection = document.getElementById('form-section');
const paymentSection = document.getElementById('payment-section');
const receiptSection = document.getElementById('receipt-section');

const regForm = document.getElementById('registration-form');
const formError = document.getElementById('form-error');
const submitBtn = document.getElementById('submit-btn');

const paymentSummary = document.getElementById('payment-summary');
const adminWaNotice = document.getElementById('admin-wa-notice');
const payNowBtn = document.getElementById('pay-now-btn');
const backBtn = document.getElementById('back-btn');

const receiptDetails = document.getElementById('receipt-details');
const studentWaNotice = document.getElementById('student-wa-notice');
const printReceiptBtn = document.getElementById('print-receipt-btn');
const newRegBtn = document.getElementById('new-reg-btn');

async function loadConfig() {
  try {
    const res = await fetch('/api/config');
    appConfig = await res.json();
    document.getElementById('fee-badge').textContent = `Registration Fee: ₹${appConfig.examFee}`;
    document.getElementById('pay-amount').textContent = appConfig.examFee;
  } catch (err) {
    console.error('Failed to load config:', err);
  }
}

function showError(msg) {
  formError.textContent = msg;
  formError.classList.remove('hidden');
}

function clearError() {
  formError.textContent = '';
  formError.classList.add('hidden');
}

function renderSummaryRows(reg) {
  const rows = [
    ['Registration ID', reg.regId],
    ["Student's Name", reg.studentName],
    ['Class', reg.studentClass],
    ['School Name', reg.schoolName],
    ["Father's Name", reg.fatherName],
    ['Mobile Number', reg.mobile],
    ['Exam Fee', `₹${reg.amount}`],
  ];
  return rows
    .map(
      ([k, v]) =>
        `<div class="summary-row"><span>${k}</span><strong>${v}</strong></div>`
    )
    .join('');
}

regForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearError();

  const payload = {
    studentName: document.getElementById('studentName').value.trim(),
    studentClass: document.getElementById('studentClass').value.trim(),
    schoolName: document.getElementById('schoolName').value.trim(),
    fatherName: document.getElementById('fatherName').value.trim(),
    mobile: document.getElementById('mobile').value.trim(),
  };

  if (!payload.studentName || !payload.studentClass || !payload.schoolName || !payload.fatherName || !payload.mobile) {
    showError('Please fill in all required fields.');
    return;
  }

  if (!/^\d{10}$/.test(payload.mobile)) {
    showError('Please enter a valid 10-digit mobile number.');
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Submitting...';

  try {
    const res = await fetch('/api/register', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      showError(data.error || 'Registration failed.');
      return;
    }

    currentRegistration = data.registration;
    paymentSummary.innerHTML = renderSummaryRows(currentRegistration);

    if (data.adminNotification.autoSent) {
      adminWaNotice.innerHTML = 'WhatsApp notification automatically sent to Star Maker Coaching Centre (7091108749).';
    } else {
      adminWaNotice.innerHTML = `Registration saved! <a href="${data.adminNotification.waLink}" target="_blank" rel="noopener">Click here to notify Admin on WhatsApp</a>.`;
    }

    formSection.classList.add('hidden');
    paymentSection.classList.remove('hidden');
  } catch (err) {
    showError('Network error. Please try again.');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Register & Proceed to Payment';
  }
});

backBtn.addEventListener('click', () => {
  paymentSection.classList.add('hidden');
  formSection.classList.remove('hidden');
});

payNowBtn.addEventListener('click', async () => {
  if (!currentRegistration) return;
  payNowBtn.disabled = true;
  payNowBtn.textContent = 'Processing...';

  try {
    const orderRes = await fetch('/api/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ regId: currentRegistration.regId }),
    });
    const orderData = await orderRes.json();

    if (!orderRes.ok) {
      alert(orderData.error || 'Could not initiate payment.');
      return;
    }

    if (orderData.demo) {
      await completeVerification({ regId: currentRegistration.regId, demo: true });
      return;
    }

    const options = {
      key: orderData.keyId,
      amount: orderData.amount,
      currency: orderData.currency,
      name: 'Star Maker Coaching Centre',
      description: 'Talent Scholarship & Award Test Fee',
      order_id: orderData.orderId,
      prefill: {
        name: currentRegistration.studentName,
        contact: currentRegistration.mobile,
      },
      theme: { color: '#0f172a' },
      handler: async function (response) {
        await completeVerification({
          regId: currentRegistration.regId,
          razorpay_order_id: response.razorpay_order_id,
          razorpay_payment_id: response.razorpay_payment_id,
          razorpay_signature: response.razorpay_signature,
        });
      },
    };

    const rzp = new Razorpay(options);
    rzp.open();
  } catch (err) {
    alert('Payment error. Please try again.');
  } finally {
    payNowBtn.disabled = false;
    payNowBtn.innerHTML = `Pay ₹<span id="pay-amount">${appConfig.examFee}</span> Now`;
  }
});

async function completeVerification(payload) {
  const res = await fetch('/api/verify-payment', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    alert(data.error || 'Payment verification failed.');
    return;
  }

  const reg = data.registration;
  currentRegistration = reg;

  const receiptRows = [
    ['Receipt No', reg.receiptNo],
    ['Registration ID', reg.regId],
    ['Payment ID', reg.paymentId],
    ['Payment Status', 'PAID'],
    ['Amount Paid', `₹${reg.amount}`],
    ["Student's Name", reg.studentName],
    ['Class', reg.studentClass],
    ['School Name', reg.schoolName],
    ["Father's Name", reg.fatherName],
    ['Mobile Number', reg.mobile],
  ];

  receiptDetails.innerHTML = receiptRows
    .map(
      ([k, v]) =>
        `<div class="summary-row"><span>${k}</span><strong>${v}</strong></div>`
    )
    .join('');

  if (data.studentNotification.autoSent) {
    studentWaNotice.innerHTML = `Payment confirmation message sent to your WhatsApp (${reg.mobile}) and Coaching Centre (7091108749).`;
  } else {
    studentWaNotice.innerHTML = `Payment Successful! <a href="${data.studentNotification.waLink}" target="_blank" rel="noopener">Get Receipt on WhatsApp</a> &nbsp;|&nbsp; <a href="${data.adminNotification.waLink}" target="_blank" rel="noopener">Send Paid Details to Coaching (7091108749)</a>`;
  }

  paymentSection.classList.add('hidden');
  receiptSection.classList.remove('hidden');
}

printReceiptBtn.addEventListener('click', () => {
  window.print();
});

newRegBtn.addEventListener('click', () => {
  regForm.reset();
  currentRegistration = null;
  receiptSection.classList.add('hidden');
  formSection.classList.remove('hidden');
});

loadConfig();

// Rotate header photo every 5 seconds (add more filenames like 'pic2.jpg', 'pic3.jpg' to this list)
const headerPhotos = ['pic1.jpg', 'pic2.jpg'];
let currentPhotoIndex = 0;
const headerPhotoEl = document.getElementById('header-photo');
if (headerPhotoEl && headerPhotos.length > 1) {
  setInterval(() => {
    currentPhotoIndex = (currentPhotoIndex + 1) % headerPhotos.length;
    headerPhotoEl.style.opacity = '0.3';
    setTimeout(() => {
      headerPhotoEl.src = headerPhotos[currentPhotoIndex];
      headerPhotoEl.style.opacity = '1';
    }, 200);
  }, 5000);
}
