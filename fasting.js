
import { auth, db } from "./firebase-config.js";

import {
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-auth.js";

import {
  collection,
  doc,
  onSnapshot,
  setDoc,
  deleteDoc,
  serverTimestamp
} from "https://www.gstatic.com/firebasejs/12.17.1/firebase-firestore.js";


const $ = (id) => document.getElementById(id);

const fastingForm = $("fastingForm");
const fastDate = $("fastDate");
const fastType = $("fastType");
const fastStatus = $("fastStatus");
const saveButton = $("saveFastButton");
const formMessage = $("formMessage");

const calendarGrid = $("calendarGrid");
const calendarMonth = $("calendarMonth");
const recordsList = $("recordsList");

const today = new Date();

let currentUser = null;
let currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
let selectedDate = formatDate(today);
let fastingRecords = {};
let qadaTarget = 0;

let stopRecordsListener = null;
let stopSettingsListener = null;

const typeLabels = {
  ramadan: "Ramadan",
  qada: "Qada",
  monday: "Monday Sunnah",
  thursday: "Thursday Sunnah",
  "white-days": "Three White Days",
  arafah: "Day of Arafah",
  ashura: "Ashura",
  shawwal: "Six days of Shawwal",
  "other-sunnah": "Other Sunnah fast"
};

function formatDate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");

  return `${year}-${month}-${day}`;
}

function displayDate(dateString) {
  const date = new Date(`${dateString}T00:00:00`);

  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric"
  });
}

function showMessage(message, isError = false) {
  formMessage.textContent = message;
  formMessage.style.color = isError ? "#d99b9b" : "#91c5a8";
}

function setLoading(loading) {
  saveButton.disabled = loading;
  saveButton.textContent = loading
    ? "Saving..."
    : "Save fasting record";
}


// Display today's date
$("todayLabel").textContent = today.toLocaleDateString(undefined, {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric"
});

fastDate.value = selectedDate;


// Authentication
onAuthStateChanged(auth, (user) => {
  currentUser = user;

  if (stopRecordsListener) {
    stopRecordsListener();
    stopRecordsListener = null;
  }

  if (stopSettingsListener) {
    stopSettingsListener();
    stopSettingsListener = null;
  }

  if (!user) {
    $("authMessage").classList.add("show");
    return;
  }

  $("authMessage").classList.remove("show");

  listenToFastingRecords(user.uid);
  listenToFastingSettings(user.uid);
});


// Listen to this user's fasting records
function listenToFastingRecords(uid) {
  const recordsRef = collection(
    db,
    "users",
    uid,
    "fastingRecords"
  );

  stopRecordsListener = onSnapshot(
    recordsRef,
    (snapshot) => {
      fastingRecords = {};

      snapshot.forEach((recordDoc) => {
        const data = recordDoc.data();

        if (
          /^\d{4}-\d{2}-\d{2}$/.test(data.date || "") &&
          typeLabels[data.type] &&
          ["completed", "planned", "missed"].includes(data.status)
        ) {
          fastingRecords[data.date] = data;
        }
      });

      updateStatistics();
      renderCalendar();
      renderRecords();
    },
    (error) => {
      console.error("Fasting records error:", error);
      showMessage("Unable to load fasting records. Please try again.", true);
    }
  );
}


// Listen to the user's Qada target
function listenToFastingSettings(uid) {
  const settingsRef = doc(
    db,
    "users",
    uid,
    "fastingSettings",
    "progress"
  );

  stopSettingsListener = onSnapshot(
    settingsRef,
    (snapshot) => {
      qadaTarget = snapshot.exists()
        ? Number(snapshot.data().qadaTarget || 0)
        : 0;

      $("qadaTarget").value = qadaTarget;
      updateStatistics();
    },
    (error) => {
      console.error("Fasting settings error:", error);
    }
  );
}


// Save or update a fasting record
fastingForm.addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentUser) {
    showMessage("Please sign in first.", true);
    return;
  }

  const date = fastDate.value;
  const type = fastType.value;
  const status = fastStatus.value;

  if (!date || !typeLabels[type]) {
    showMessage("Please select a valid date and fast type.", true);
    return;
  }

  if (!["completed", "planned", "missed"].includes(status)) {
    showMessage("Please select a valid status.", true);
    return;
  }

  setLoading(true);
  showMessage("");

  try {
    const recordRef = doc(
      db,
      "users",
      currentUser.uid,
      "fastingRecords",
      date
    );

    await setDoc(recordRef, {
      date,
      type,
      status,
      updatedAt: serverTimestamp()
    }, { merge: true });

    selectedDate = date;
    currentMonth = new Date(
      Number(date.slice(0, 4)),
      Number(date.slice(5, 7)) - 1,
      1
    );

    showMessage("Your fasting record has been saved.");
    renderCalendar();

  } catch (error) {
    console.error("Could not save fasting record:", error);

    showMessage(
      error.code === "permission-denied"
        ? "Firebase permissions denied this save. Check your Firestore rules."
        : "Could not save your record. Please try again.",
      true
    );

  } finally {
    setLoading(false);
  }
});


// Save the user's Qada target
$("qadaTargetForm").addEventListener("submit", async (event) => {
  event.preventDefault();

  if (!currentUser) return;

  const target = Number($("qadaTarget").value);

  if (
    !Number.isInteger(target) ||
    target < 0 ||
    target > 365
  ) {
    alert("Enter a number between 0 and 365.");
    return;
  }

  try {
    const settingsRef = doc(
      db,
      "users",
      currentUser.uid,
      "fastingSettings",
      "progress"
    );

    await setDoc(settingsRef, {
      qadaTarget: target,
      updatedAt: serverTimestamp()
    }, { merge: true });

    alert("Your Qada target has been saved.");

  } catch (error) {
    console.error(error);
    alert("Could not save your Qada target. Please try again.");
  }
});


// Calculate progress
function updateStatistics() {
  const records = Object.values(fastingRecords);

  const completed = records.filter(
    (record) => record.status === "completed"
  );

  const ramadan = completed.filter(
    (record) => record.type === "ramadan"
  );

  const qada = completed.filter(
    (record) => record.type === "qada"
  );

  const sunnah = completed.filter(
    (record) =>
      record.type !== "ramadan" &&
      record.type !== "qada"
  );

  $("completedCount").textContent = completed.length;
  $("ramadanCount").textContent = ramadan.length;
  $("sunnahCount").textContent = sunnah.length;
  $("qadaCount").textContent = qada.length;

  const remaining = Math.max(0, qadaTarget - qada.length);

  $("qadaProgressText").textContent =
    `${Math.min(qada.length, qadaTarget)} of ${qadaTarget}`;

  $("qadaRemaining").textContent =
    `${remaining} remaining`;

  const percentage = qadaTarget > 0
    ? Math.min(100, (qada.length / qadaTarget) * 100)
    : 0;

  $("qadaProgressBar").style.width = `${percentage}%`;
}


// Calendar rendering
function renderCalendar() {
  const year = currentMonth.getFullYear();
  const month = currentMonth.getMonth();

  calendarMonth.textContent = currentMonth.toLocaleDateString(
    undefined,
    { month: "long", year: "numeric" }
  );

  calendarGrid.innerHTML = "";

  const firstDay = new Date(year, month, 1);
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  // Monday-first calendar
  const startingOffset = (firstDay.getDay() + 6) % 7;

  for (let i = 0; i < startingOffset; i++) {
    const empty = document.createElement("div");
    empty.className = "calendar-day empty";
    calendarGrid.appendChild(empty);
  }

  for (let day = 1; day <= daysInMonth; day++) {
    const date = formatDate(new Date(year, month, day));
    const record = fastingRecords[date];

    const button = document.createElement("button");
    button.type = "button";
    button.className = "calendar-day";
    button.textContent = day;
    button.dataset.date = date;
    button.setAttribute("aria-label", displayDate(date));

    if (date === formatDate(today)) {
      button.classList.add("today");
    }

    if (date === selectedDate) {
      button.classList.add("selected");
    }

    if (record) {
      button.classList.add(record.status);
    }

    calendarGrid.appendChild(button);
  }
}


// Select a date from the calendar
calendarGrid.addEventListener("click", (event) => {
  const button = event.target.closest("[data-date]");

  if (!button) return;

  selectedDate = button.dataset.date;
  fastDate.value = selectedDate;

  const existingRecord = fastingRecords[selectedDate];

  if (existingRecord) {
    fastType.value = existingRecord.type;
    fastStatus.value = existingRecord.status;
  } else {
    const selected = new Date(`${selectedDate}T00:00:00`);
    const weekday = selected.getDay();

    fastType.value =
      weekday === 1 ? "monday" :
      weekday === 4 ? "thursday" :
      "other-sunnah";

    fastStatus.value = "completed";
  }

  showMessage("");
  renderCalendar();
});


// Changing the date field updates the selected calendar date
fastDate.addEventListener("change", () => {
  if (!fastDate.value) return;

  selectedDate = fastDate.value;

  currentMonth = new Date(
    Number(selectedDate.slice(0, 4)),
    Number(selectedDate.slice(5, 7)) - 1,
    1
  );

  const existingRecord = fastingRecords[selectedDate];

  if (existingRecord) {
    fastType.value = existingRecord.type;
    fastStatus.value = existingRecord.status;
  }

  renderCalendar();
});


// Month navigation
$("previousMonth").addEventListener("click", () => {
  currentMonth = new Date(
    currentMonth.getFullYear(),
    currentMonth.getMonth() - 1,
    1
  );

  renderCalendar();
});

$("nextMonth").addEventListener("click", () => {
  currentMonth = new Date(
    currentMonth.getFullYear(),
    currentMonth.getMonth() + 1,
    1
  );

  renderCalendar();
});


// Recent records
function renderRecords() {
  const entries = Object.values(fastingRecords)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 12);

  recordsList.innerHTML = "";

  if (entries.length === 0) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = "No fasting records yet. Add your first record above.";
    recordsList.appendChild(empty);
    return;
  }

  entries.forEach((record) => {
    const item = document.createElement("div");
    item.className = "record-item";

    const info = document.createElement("div");
    info.className = "record-info";

    const title = document.createElement("strong");
    title.textContent = typeLabels[record.type] || "Fasting record";

    const date = document.createElement("span");
    date.textContent = displayDate(record.date);

    info.append(title, date);

    const status = document.createElement("span");
    status.className = `record-status ${record.status}`;
    status.textContent = record.status;

    const remove = document.createElement("button");
    remove.className = "delete-record";
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", "Delete fasting record");

    remove.addEventListener("click", () => {
      deleteFastingRecord(record.date);
    });

    item.append(info, status, remove);
    recordsList.appendChild(item);
  });
}


// Delete a record
async function deleteFastingRecord(date) {
  if (!currentUser) return;

  const confirmed = confirm(
    `Delete the fasting record for ${displayDate(date)}?`
  );

  if (!confirmed) return;

  try {
    const recordRef = doc(
      db,
      "users",
      currentUser.uid,
      "fastingRecords",
      date
    );

    await deleteDoc(recordRef);

    if (selectedDate === date) {
      fastType.value = "other-sunnah";
      fastStatus.value = "completed";
    }

  } catch (error) {
    console.error(error);
    alert("Could not delete this record. Please try again.");
  }
}


// Initial calendar
renderCalendar();
