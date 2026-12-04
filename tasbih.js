document.addEventListener("DOMContentLoaded", () => {
  const $ = id => document.getElementById(id);

  const countNumber = $("countNumber");
  const targetDisplay = $("targetDisplay");
  const progressFill = $("progressFill");
  const remainingText = $("remainingText");
  const percentageText = $("percentageText");
  const tapBtn = $("tapBtn");
  const resetBtn = $("resetBtn");
  const undoBtn = $("undoBtn");
  const targetBtn = $("targetBtn");
  const dhikrSelect = $("dhikrSelect");
  const arabicText = $("arabicText");
  const translationText = $("translationText");
  const voiceBtn = $("voiceBtn");
  const voiceStatus = $("voiceStatus");
  const ringNumber = $("ringNumber");
  const beadOrbit = $("beadOrbit");
  const toastElement = $("toast");

  const dhikrData = {
    "SubhanAllah": {
      arabic: "سُبْحَانَ اللَّهِ",
      translation: "Glory be to Allah",
      phrases: ["subhanallah", "subhan allah", "subhanallah"]
    },
    "Alhamdulillah": {
      arabic: "الْحَمْدُ لِلَّهِ",
      translation: "All praise is due to Allah",
      phrases: ["alhamdulillah", "alhamdulilah", "al hamdulillah"]
    },
    "Allahu Akbar": {
      arabic: "اللَّهُ أَكْبَرُ",
      translation: "Allah is the Greatest",
      phrases: ["allahu akbar", "allah akbar", "allahuakbar"]
    },
    "Astaghfirullah": {
      arabic: "أَسْتَغْفِرُ اللَّهَ",
      translation: "I seek forgiveness from Allah",
      phrases: ["astaghfirullah", "astagfirullah", "astaghfir allah"]
    },
    "La ilaha illallah": {
      arabic: "لَا إِلَٰهَ إِلَّا اللَّهُ",
      translation: "There is no deity worthy of worship except Allah",
      phrases: ["la ilaha illallah", "la ilaha ilallah", "la ilaha illa allah"]
    },
    "Salawat": {
      arabic: "اللَّهُمَّ صَلِّ عَلَى مُحَمَّدٍ",
      translation: "O Allah, send blessings upon Muhammad",
      phrases: [
        "allahumma salli ala muhammad",
        "allahumma salli ala nabi",
        "salawat"
      ]
    }
  };

  const storageKey = "iqranix_tasbih_v2";

  let count = 0;
  let target = 33;
  let currentMode = "journey";
  let recognition = null;
  let listening = false;
  let toastTimer = null;

  function loadProgress() {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));

      if (saved) {
        count = Math.max(0, Number(saved.count) || 0);
        target = Math.max(1, Number(saved.target) || 33);

        if (dhikrData[saved.dhikr]) {
          dhikrSelect.value = saved.dhikr;
        }
      }
    } catch (error) {
      console.warn("Could not load Tasbih progress:", error);
    }
  }

  function saveProgress() {
    localStorage.setItem(storageKey, JSON.stringify({
      count,
      target,
      dhikr: dhikrSelect.value
    }));
  }

  function showToast(message) {
    toastElement.textContent = message;
    toastElement.classList.add("show");

    clearTimeout(toastTimer);

    toastTimer = setTimeout(() => {
      toastElement.classList.remove("show");
    }, 2200);
  }

  function updateDhikr() {
    const data = dhikrData[dhikrSelect.value];

    arabicText.textContent = data.arabic;
    translationText.textContent = data.translation;

    const centerText = document.querySelector(".bead-center small");

    if (centerText) {
      centerText.textContent = dhikrSelect.value.toUpperCase();
    }

    saveProgress();
  }

  function updateJourney() {
    const progress = Math.min(count / target, 1);
    const stage = Math.min(33, Math.round(progress * 33));

    $("sceneProgressFill").style.width = `${progress * 100}%`;
    $("sceneStage").textContent = `${stage} / 33`;

    const scene = $("sceneImage");
    const glow = document.querySelector(".scene-glow");

    scene.style.filter =
      `brightness(${1 + progress * 0.28}) saturate(${1 + progress * 0.3})`;

    glow.style.opacity = String(0.08 + progress * 0.55);

    const titles = [
      "A moment of remembrance",
      "Continue your remembrance",
      "Keep your heart present",
      "A quieter moment",
      "Your journey continues"
    ];

    const messages = [
      "Take your time. Every moment of dhikr is an opportunity to reflect.",
      "Continue at your own pace. Let your remembrance be sincere.",
      "Pause, reflect and keep remembering Allah.",
      "May this moment bring you peace and reflection.",
      "You have reached your target. May Allah accept your remembrance."
    ];

    let messageIndex = 0;

    if (progress >= 1) {
      messageIndex = 4;
    } else if (progress >= 0.75) {
      messageIndex = 3;
    } else if (progress >= 0.5) {
      messageIndex = 2;
    } else if (progress >= 0.2) {
      messageIndex = 1;
    }

    $("journeyTitle").textContent = titles[messageIndex];
    $("journeyMessage").textContent = messages[messageIndex];
  }

  function updateBeads() {
    const beads = document.querySelectorAll(".bead");

    beads.forEach((bead, index) => {
      bead.classList.toggle("active", index < count % 33);
    });

    beadOrbit.style.transform =
      `rotate(${(count % 33) * (360 / 33)}deg)`;
  }

  function render() {
    const progress = Math.min(count / target, 1);
    const percentage = Math.round(progress * 100);
    const remaining = Math.max(0, target - count);

    countNumber.textContent = count;
    targetDisplay.textContent = target;
    ringNumber.textContent = count;

    progressFill.style.width = `${percentage}%`;
    remainingText.textContent =
      remaining === 0 ? "Target completed" : `${remaining} remaining`;

    percentageText.textContent = `${percentage}%`;

    updateJourney();
    updateBeads();
    saveProgress();
  }

  function increment(source = "tap") {
    count++;
    render();

    if (navigator.vibrate) {
      navigator.vibrate(25);
    }

    if (count === target) {
      showToast("Target completed. May Allah accept your remembrance.");
    } else if (source === "voice") {
      showToast("Voice count recorded");
    }
  }

  function undoCount() {
    if (count <= 0) {
      showToast("The counter is already at zero");
      return;
    }

    count--;
    render();
    showToast("Last count undone");
  }

  function resetCount() {
    if (count === 0) {
      showToast("Your counter is already at zero");
      return;
    }

    if (!confirm("Reset your Tasbih count to zero?")) {
      return;
    }

    count = 0;
    render();
    showToast("Counter reset");
  }

  function changeTarget() {
    const answer = prompt(
      "Choose your Tasbih target (33, 99, 100 or another number):",
      String(target)
    );

    if (answer === null) return;

    const newTarget = Number(answer);

    if (!Number.isInteger(newTarget) || newTarget < 1 || newTarget > 10000) {
      showToast("Please enter a valid target between 1 and 10,000");
      return;
    }

    target = newTarget;
    render();
    showToast(`New target set to ${target}`);
  }

  function setMode(mode) {
    currentMode = mode;

    document.querySelectorAll(".mode-btn").forEach(button => {
      button.classList.toggle(
        "active",
        button.dataset.mode === mode
      );
    });

    $("journeyScene").classList.toggle("hidden", mode !== "journey");
    $("beadsScene").classList.toggle("hidden", mode !== "beads");
    $("ringScene").classList.toggle("hidden", mode !== "ring");
  }

  function createBeads() {
    beadOrbit.querySelectorAll(".bead").forEach(bead => bead.remove());

    const totalBeads = 33;
    const radius = 108;
    const center = 115;

    for (let i = 0; i < totalBeads; i++) {
      const angle = (i / totalBeads) * Math.PI * 2 - Math.PI / 2;

      const bead = document.createElement("div");
      bead.className = "bead";

      bead.style.left =
        `${center + Math.cos(angle) * radius}px`;

      bead.style.top =
        `${center + Math.sin(angle) * radius}px`;

      beadOrbit.appendChild(bead);
    }
  }

  function normalizeSpeech(text) {
    return text
      .toLowerCase()
      .replace(/[.,!?;:]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function matchesDhikr(transcript) {
    const normalized = normalizeSpeech(transcript);
    const phrases = dhikrData[dhikrSelect.value].phrases;

    return phrases.some(phrase => {
      const normalizedPhrase = normalizeSpeech(phrase);

      return normalized === normalizedPhrase ||
        normalized.includes(normalizedPhrase);
    });
  }

  function stopVoice() {
    listening = false;

    if (recognition) {
      recognition.stop();
    }

    voiceBtn.textContent = "Start";
    voiceBtn.classList.remove("listening");
    voiceStatus.textContent = "Voice counting is off";
  }

  function startVoice() {
    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      showToast("Voice counting is not supported in this browser");
      voiceStatus.textContent =
        "Try a browser that supports speech recognition.";
      return;
    }

    if (listening) {
      stopVoice();
      return;
    }

    recognition = new SpeechRecognition();

    recognition.lang = "en-US";
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.maxAlternatives = 3;

    listening = true;

    voiceBtn.textContent = "Stop";
    voiceBtn.classList.add("listening");
    voiceStatus.textContent = "Listening for your selected dhikr...";

    recognition.onresult = event => {
      for (
        let i = event.resultIndex;
        i < event.results.length;
        i++
      ) {
        if (!event.results[i].isFinal) continue;

        const alternatives = Array.from(event.results[i])
          .map(result => result.transcript);

        const matched = alternatives.some(matchesDhikr);

        if (matched) {
          increment("voice");
        }
      }
    };

    recognition.onerror = event => {
      if (event.error === "not-allowed" ||
          event.error === "service-not-allowed") {
        listening = false;
        voiceBtn.textContent = "Start";
        voiceBtn.classList.remove("listening");
        voiceStatus.textContent = "Microphone permission was denied.";
        showToast("Please allow microphone access in your browser");
        return;
      }

      if (event.error !== "no-speech" && event.error !== "aborted") {
        voiceStatus.textContent = "Voice recognition encountered an error.";
      }
    };

    recognition.onend = () => {
      if (listening) {
        try {
          recognition.start();
        } catch (error) {
          // Recognition may already be restarting.
        }
      } else {
        voiceBtn.textContent = "Start";
        voiceBtn.classList.remove("listening");
      }
    };

    try {
      recognition.start();
    } catch (error) {
      listening = false;
      voiceBtn.textContent = "Start";
      voiceBtn.classList.remove("listening");
      voiceStatus.textContent = "Could not start voice recognition.";
      showToast("Could not start the microphone");
    }
  }

  // Main controls
  tapBtn.addEventListener("click", () => increment("tap"));
  undoBtn.addEventListener("click", undoCount);
  resetBtn.addEventListener("click", resetCount);
  targetBtn.addEventListener("click", changeTarget);
  voiceBtn.addEventListener("click", startVoice);

  dhikrSelect.addEventListener("change", () => {
    updateDhikr();

    if (listening) {
      stopVoice();
      showToast("Voice counting stopped. Start again for the new dhikr.");
    }

    render();
  });

  document.querySelectorAll(".mode-btn").forEach(button => {
    button.addEventListener("click", () => {
      setMode(button.dataset.mode);
    });
  });

  $("backBtn").addEventListener("click", () => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.href = "index.html";
    }
  });

  // Spacebar counting, without interfering with buttons or inputs
  document.addEventListener("keydown", event => {
    const tag = document.activeElement.tagName;

    if (
      event.code === "Space" &&
      !["BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(tag)
    ) {
      event.preventDefault();
      increment("tap");
    }
  });

  // Initialise page
  loadProgress();
  createBeads();
  updateDhikr();
  setMode("journey");
  render();

  window.addEventListener("beforeunload", () => {
    if (listening) {
      stopVoice();
    }
  });
});
