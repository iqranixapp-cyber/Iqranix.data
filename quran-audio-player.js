
/* =========================================================
   IQRANIX QURAN AUDIO PLAYER
   QURAN FOUNDATION AUDIO
========================================================= */

(() => {
  "use strict";

  const params = new URLSearchParams(window.location.search);

  const audio = document.getElementById("quranAudio");

  const elements = {
    reciterImage: document.getElementById("playerReciterImage"),
    imageFallback: document.getElementById("playerImageFallback"),

    surahName: document.getElementById("playerSurahName"),
    arabicName: document.getElementById("playerArabicName"),
    reciterName: document.getElementById("playerReciterName"),

    playButton: document.getElementById("playButton"),
    playIcon: document.getElementById("playIcon"),
    pauseIcon: document.getElementById("pauseIcon"),

    restartButton: document.getElementById("restartButton"),
    repeatButton: document.getElementById("repeatButton"),

    progress: document.getElementById("audioProgress"),
    currentTime: document.getElementById("currentTime"),
    duration: document.getElementById("duration"),

    status: document.getElementById("playerStatus"),

    speedButton: document.getElementById("speedButton"),
    speedLabel: document.getElementById("speedLabel"),

    sleepButton: document.getElementById("sleepButton"),

    moreButton: document.getElementById("moreButton"),
    backButton: document.querySelector(".player-back"),
    backToSurahs: document.getElementById("backToSurahs")
  };


  /* =======================================================
     PLAYER STATE
  ======================================================= */

  let isSeeking = false;

  let sleepTimer = null;

  let sleepRemaining = 0;

  const playbackSpeeds = [0.75, 1, 1.25, 1.5, 1.75, 2];

  let speedIndex = 1;


  /* =======================================================
     URL INFORMATION
  ======================================================= */

  const reciterKey = params.get("reciter") || "";

  const reciterName = params.get("reciterName") || "Quran Reciter";

  const surahName = params.get("surahName") || "Quran Recitation";

  const surahArabic = params.get("surahArabic") || "القرآن الكريم";

  const imageUrl = params.get("reciterImage") || "";

  const audioUrl = params.get("audio") || "";

  const durationParam = Number(params.get("duration") || 0);


  /* =======================================================
     GENERAL HELPERS
  ======================================================= */

  function setStatus(message) {
    if (elements.status) {
      elements.status.textContent = message;
    }
  }


  function formatTime(seconds) {
    if (!Number.isFinite(seconds) || seconds < 0) {
      return "0:00";
    }

    seconds = Math.floor(seconds);

    const hours = Math.floor(seconds / 3600);

    const minutes = Math.floor((seconds % 3600) / 60);

    const remainingSeconds = seconds % 60;

    const formattedSeconds = String(remainingSeconds).padStart(2, "0");

    if (hours > 0) {
      return `${hours}:${String(minutes).padStart(2, "0")}:${formattedSeconds}`;
    }

    return `${minutes}:${formattedSeconds}`;
  }


  function validHttpsUrl(value) {
    try {
      const url = new URL(value);

      return url.protocol === "https:";
    } catch {
      return false;
    }
  }


  /* =======================================================
     RECITER AND SURAH INFORMATION
  ======================================================= */

  function loadTrackInformation() {
    if (elements.reciterName) {
      elements.reciterName.textContent = reciterName;
    }

    if (elements.surahName) {
      elements.surahName.textContent = surahName;
    }

    if (elements.arabicName) {
      elements.arabicName.textContent = surahArabic;
    }

    document.title = `${surahName} | IQRANIX`;


    // Load reciter portrait

    if (elements.reciterImage && imageUrl) {
      const image = new URL(imageUrl, window.location.href);

      if (
        image.protocol === "https:" ||
        image.origin === window.location.origin
      ) {
        elements.reciterImage.src = image.href;

        elements.reciterImage.onload = () => {
          elements.reciterImage.hidden = false;

          if (elements.imageFallback) {
            elements.imageFallback.hidden = true;
          }
        };

        elements.reciterImage.onerror = showImageFallback;
      } else {
        showImageFallback();
      }
    } else {
      showImageFallback();
    }
  }


  function showImageFallback() {
    if (elements.reciterImage) {
      elements.reciterImage.hidden = true;
    }

    if (elements.imageFallback) {
      elements.imageFallback.hidden = false;
    }
  }


  /* =======================================================
     BACK NAVIGATION
  ======================================================= */

  function configureBackLinks() {
    const destination = new URL(
      "quran-audio-surahs.html",
      window.location.href
    );

    if (reciterKey) {
      destination.searchParams.set("reciter", reciterKey);
    }

    if (elements.backButton) {
      elements.backButton.href = destination.href;
    }

    if (elements.backToSurahs) {
      elements.backToSurahs.href = destination.href;
    }
  }


  /* =======================================================
     AUDIO INITIALIZATION
  ======================================================= */

  function loadAudio() {
    if (!audio) {
      setStatus("Audio player could not be initialized.");
      return;
    }

    if (!audioUrl || !validHttpsUrl(audioUrl)) {
      setStatus("Invalid audio link. Please return and try again.");

      if (elements.playButton) {
        elements.playButton.disabled = true;
      }

      return;
    }

    audio.src = audioUrl;

    audio.preload = "metadata";

    audio.load();

    setStatus("Loading recitation...");
  }


  /* =======================================================
     PLAY AND PAUSE
  ======================================================= */

  function updatePlayButton(playing) {
    if (elements.playIcon) {
      elements.playIcon.hidden = playing;
    }

    if (elements.pauseIcon) {
      elements.pauseIcon.hidden = !playing;
    }

    if (elements.playButton) {
      elements.playButton.setAttribute(
        "aria-label",
        playing ? "Pause audio" : "Play audio"
      );
    }
  }


  async function playAudio() {
    if (!audio || !audio.src) {
      setStatus("Audio is not available.");
      return;
    }

    try {
      setStatus("Starting recitation...");

      await audio.play();

      updatePlayButton(true);

      setStatus("Now playing");
    } catch (error) {
      console.error("IQRANIX audio playback error:", error);

      updatePlayButton(false);

      if (error.name === "NotAllowedError") {
        setStatus("Tap play again to start the recitation.");
      } else {
        setStatus("Unable to play this recitation. Please try again.");
      }
    }
  }


  function pauseAudio() {
    if (!audio) return;

    audio.pause();

    updatePlayButton(false);

    setStatus("Recitation paused");
  }


  function togglePlayback() {
    if (!audio) return;

    if (audio.paused) {
      playAudio();
    } else {
      pauseAudio();
    }
  }


  /* =======================================================
     RESTART
  ======================================================= */

  function restartAudio() {
    if (!audio) return;

    audio.currentTime = 0;

    if (audio.paused) {
      playAudio();
    } else {
      setStatus("Restarting recitation...");
    }
  }


  /* =======================================================
     PROGRESS AND SEEKING
  ======================================================= */

  function updateProgress() {
    if (!audio) return;

    const duration = audio.duration;

    if (!Number.isFinite(duration) || duration <= 0) {
      return;
    }

    if (!isSeeking && elements.progress) {
      elements.progress.value =
        (audio.currentTime / duration) * 100;
    }

    if (elements.currentTime) {
      elements.currentTime.textContent =
        formatTime(audio.currentTime);
    }

    if (elements.duration) {
      elements.duration.textContent =
        formatTime(duration);
    }
  }


  function seekAudio() {
    if (!audio || !elements.progress) return;

    const duration = audio.duration;

    if (!Number.isFinite(duration) || duration <= 0) {
      return;
    }

    const percentage = Number(elements.progress.value);

    audio.currentTime = (percentage / 100) * duration;

    isSeeking = false;

    updateProgress();
  }


  /* =======================================================
     REPEAT SURAH
  ======================================================= */

  function toggleRepeat() {
    if (!audio || !elements.repeatButton) return;

    audio.loop = !audio.loop;

    elements.repeatButton.classList.toggle("active", audio.loop);

    elements.repeatButton.setAttribute(
      "aria-pressed",
      String(audio.loop)
    );

    setStatus(
      audio.loop
        ? "Repeat enabled"
        : "Repeat disabled"
    );
  }


  /* =======================================================
     PLAYBACK SPEED
  ======================================================= */

  function changeSpeed() {
    if (!audio) return;

    speedIndex = (speedIndex + 1) % playbackSpeeds.length;

    const speed = playbackSpeeds[speedIndex];

    audio.playbackRate = speed;

    if (elements.speedLabel) {
      elements.speedLabel.textContent = `${speed.toFixed(2).replace(/0$/, "")}x`;
    }

    setStatus(`Playback speed: ${speed}x`);
  }


  /* =======================================================
     SLEEP TIMER
  ======================================================= */

  function updateSleepLabel(label) {
    if (!elements.sleepButton) return;

    const strong = elements.sleepButton.querySelector("strong");

    if (strong) {
      strong.textContent = label;
    }
  }


  function stopSleepTimer() {
    if (sleepTimer) {
      clearTimeout(sleepTimer);
      sleepTimer = null;
    }

    sleepRemaining = 0;

    updateSleepLabel("Off");
  }


  function startSleepTimer(minutes) {
    stopSleepTimer();

    if (!Number.isFinite(minutes) || minutes <= 0) {
      return;
    }

    sleepRemaining = minutes * 60;

    updateSleepLabel(`${minutes} min`);

    setStatus(`Sleep timer set for ${minutes} minutes`);

    sleepTimer = setTimeout(() => {
      pauseAudio();

      stopSleepTimer();

      setStatus("Sleep timer finished");
    }, minutes * 60 * 1000);
  }


  function chooseSleepTimer() {
    const choice = window.prompt(
      "Set sleep timer in minutes.\n\n" +
      "Enter 5, 10, 15, 30, 45 or 60.\n" +
      "Enter 0 to turn it off.",
      "30"
    );

    if (choice === null) return;

    const minutes = Number(choice);

    const allowed = [0, 5, 10, 15, 30, 45, 60];

    if (!allowed.includes(minutes)) {
      setStatus("Choose a valid sleep timer duration.");
      return;
    }

    if (minutes === 0) {
      stopSleepTimer();

      setStatus("Sleep timer turned off");

      return;
    }

    startSleepTimer(minutes);
  }


  /* =======================================================
     MORE BUTTON
  ======================================================= */

  async function copyAudioLink() {
    if (!audioUrl) {
      setStatus("No audio link available.");
      return;
    }

    try {
      await navigator.clipboard.writeText(audioUrl);

      setStatus("Audio link copied");
    } catch (error) {
      console.error("Clipboard error:", error);

      setStatus("Unable to copy audio link on this browser.");
    }
  }


  /* =======================================================
     AUDIO EVENTS
  ======================================================= */

  function attachAudioEvents() {
    if (!audio) return;

    audio.addEventListener("loadedmetadata", () => {
      if (elements.duration) {
        elements.duration.textContent =
          formatTime(audio.duration);
      }

      if (elements.currentTime) {
        elements.currentTime.textContent = "0:00";
      }

      if (elements.progress) {
        elements.progress.value = 0;
      }

      setStatus("Ready to play");
    });


    audio.addEventListener("timeupdate", updateProgress);


    audio.addEventListener("durationchange", updateProgress);


    audio.addEventListener("play", () => {
      updatePlayButton(true);
      setStatus("Now playing");
    });


    audio.addEventListener("pause", () => {
      updatePlayButton(false);
    });


    audio.addEventListener("waiting", () => {
      setStatus("Buffering recitation...");
    });


    audio.addEventListener("playing", () => {
      updatePlayButton(true);
      setStatus("Now playing");
    });


    audio.addEventListener("ended", () => {
      updatePlayButton(false);

      if (!audio.loop) {
        setStatus("Recitation completed");
      }
    });


    audio.addEventListener("error", () => {
      updatePlayButton(false);

      setStatus(
        "Audio could not be loaded. Check your connection and try again."
      );

      console.error("IQRANIX audio error:", audio.error);
    });
  }


  /* =======================================================
     EVENT LISTENERS
  ======================================================= */

  function attachControls() {
    elements.playButton?.addEventListener(
      "click",
      togglePlayback
    );

    elements.restartButton?.addEventListener(
      "click",
      restartAudio
    );

    elements.repeatButton?.addEventListener(
      "click",
      toggleRepeat
    );

    elements.speedButton?.addEventListener(
      "click",
      changeSpeed
    );

    elements.sleepButton?.addEventListener(
      "click",
      chooseSleepTimer
    );

    elements.moreButton?.addEventListener(
      "click",
      copyAudioLink
    );


    elements.progress?.addEventListener("pointerdown", () => {
      isSeeking = true;
    });

    elements.progress?.addEventListener("input", () => {
      if (!audio || !Number.isFinite(audio.duration)) return;

      const previewTime =
        (Number(elements.progress.value) / 100) * audio.duration;

      if (elements.currentTime) {
        elements.currentTime.textContent =
          formatTime(previewTime);
      }
    });

    elements.progress?.addEventListener("change", seekAudio);

    elements.progress?.addEventListener("pointerup", seekAudio);

    elements.progress?.addEventListener("keyup", (event) => {
      if (
        event.key === "ArrowLeft" ||
        event.key === "ArrowRight"
      ) {
        seekAudio();
      }
    });
  }


  /* =======================================================
     CLEANUP
  ======================================================= */

  window.addEventListener("pagehide", () => {
    stopSleepTimer();
  });


  /* =======================================================
     START PLAYER
  ======================================================= */

  function initializePlayer() {
    loadTrackInformation();

    configureBackLinks();

    attachAudioEvents();

    attachControls();

    loadAudio();

    updatePlayButton(false);

    if (elements.speedLabel) {
      elements.speedLabel.textContent = "1.0x";
    }

    if (durationParam > 0 && elements.duration) {
      elements.duration.textContent =
        formatTime(durationParam / 1000);
    }
  }


  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      initializePlayer,
      { once: true }
    );
  } else {
    initializePlayer();
  }

})();
