
/* =========================================================
   IQRANIX — ISLAMIC NAMES
   Complete JavaScript
   Navigation | Search | Filters | Details | Favourites
========================================================= */


/* =========================================================
   1. NAMES DATABASE

   Format:
   [English name, Arabic spelling, meaning, category, origin]

   Categories:
   quranic | prophets | companions | arabic
========================================================= */

const namesDatabase = {

boys: [

  // YOUR REQUESTED ORDER — DO NOT CHANGE
  ["Bilal","بلال","Moisture, freshness","companions","Arabic"],
  ["Yahya","يحيى","He lives; living","prophets","Arabic"],
  ["Jamal","جمال","Beauty, grace","arabic","Arabic"],
  ["Yasir","ياسر","Ease, prosperity","arabic","Arabic"],
  ["Bashir","بشير","Bearer of good news","quranic","Arabic"],
  ["Mansoor","منصور","Victorious, supported","arabic","Arabic"],

  ["Abdullah","عبد الله","Servant of Allah","companions","Arabic"],
  ["Abdur-Rahman","عبد الرحمن","Servant of the Most Merciful","companions","Arabic"],
  ["Abdul-Aziz","عبد العزيز","Servant of the Almighty","arabic","Arabic"],
  ["Abdul-Karim","عبد الكريم","Servant of the Most Generous","arabic","Arabic"],
  ["Abdul-Hakim","عبد الحكيم","Servant of the All-Wise","arabic","Arabic"],
  ["Abdul-Latif","عبد اللطيف","Servant of the Most Gentle","arabic","Arabic"],
  ["Abdul-Malik","عبد الملك","Servant of the King","arabic","Arabic"],
  ["Abdul-Qadir","عبد القادر","Servant of the All-Powerful","arabic","Arabic"],
  ["Abdul-Wahhab","عبد الوهاب","Servant of the Bestower","arabic","Arabic"],
  ["Abdul-Hadi","عبد الهادي","Servant of the Guide","arabic","Arabic"],
  ["Abdul-Majid","عبد المجيد","Servant of the Most Glorious","arabic","Arabic"],
  ["Abdul-Hamid","عبد الحميد","Servant of the Praiseworthy","arabic","Arabic"],
  ["Abdul-Ghani","عبد الغني","Servant of the Self-Sufficient","arabic","Arabic"],
  ["Abdul-Wadud","عبد الودود","Servant of the Most Loving","arabic","Arabic"],

  ["Adam","آدم","Adam; the first prophet","prophets","Arabic"],
  ["Ahmad","أحمد","Most praiseworthy","quranic","Arabic"],
  ["Ahsan","أحسن","Best, most excellent","quranic","Arabic"],
  ["Amin","أمين","Trustworthy, faithful","arabic","Arabic"],
  ["Anas","أنس","Friendliness, affection","companions","Arabic"],
  ["Ammar","عمار","One who builds or cultivates","companions","Arabic"],
  ["Amir","أمير","Leader, commander","arabic","Arabic"],
  ["Arham","أرحم","More merciful","arabic","Arabic"],
  ["Asad","أسد","Lion","arabic","Arabic"],
  ["Asim","عاصم","Protector, defender","arabic","Arabic"],
  ["Ayman","أيمن","Blessed, fortunate","arabic","Arabic"],
  ["Ayub","أيوب","Job; prophet's name","prophets","Arabic"],
  ["Abbas","عباس","Lion; stern","companions","Arabic"],
  ["Abu Bakr","أبو بكر","Name of the first Caliph","companions","Arabic"],
  ["Ali","علي","Exalted, high, noble","companions","Arabic"],
  ["Aqil","عاقل","Intelligent, wise","arabic","Arabic"],
  ["Aziz","عزيز","Mighty, dear, precious","quranic","Arabic"],
  ["Badr","بدر","Full moon","arabic","Arabic"],
  ["Bakr","بكر","Young camel; early","companions","Arabic"],
  ["Baraa","براء","Innocence, freedom from blame","arabic","Arabic"],
  ["Burhan","برهان","Proof, clear evidence","quranic","Arabic"],
  ["Dawud","داود","David; prophet's name","prophets","Arabic"],
  ["Fahd","فهد","Leopard","arabic","Arabic"],
  ["Faisal","فيصل","Decisive judge","arabic","Arabic"],
  ["Farhan","فرحان","Joyful, happy","arabic","Arabic"],
  ["Faris","فارس","Horseman, knight","arabic","Arabic"],
  ["Faruq","فاروق","One who distinguishes truth from falsehood","companions","Arabic"],
  ["Fawzan","فوزان","Success, victory","arabic","Arabic"],
  ["Fadil","فاضل","Virtuous, excellent","arabic","Arabic"],
  ["Firas","فراس","Perceptive, intelligent","arabic","Arabic"],
  ["Habib","حبيب","Beloved, dear","arabic","Arabic"],
  ["Hamza","حمزة","Strong, steadfast; lion","companions","Arabic"],
  ["Harith","حارث","Cultivator, one who works","companions","Arabic"],
  ["Hasan","حسن","Good, handsome, beautiful","companions","Arabic"],
  ["Hassan","حسان","Very handsome, good","arabic","Arabic"],
  ["Husayn","حسين","Beautiful; diminutive of Hasan","companions","Arabic"],
  ["Hud","هود","Hud; prophet's name","prophets","Arabic"],
  ["Ibrahim","إبراهيم","Abraham; prophet's name","prophets","Arabic"],
  ["Idris","إدريس","Idris; prophet's name","prophets","Arabic"],
  ["Ilyas","إلياس","Elijah; prophet's name","prophets","Arabic"],
  ["Imran","عمران","Prosperity; name in the Quran","quranic","Arabic"],
  ["Ismail","إسماعيل","Ishmael; prophet's name","prophets","Arabic"],
  ["Ishaq","إسحاق","Isaac; prophet's name","prophets","Arabic"],
  ["Isa","عيسى","Jesus; prophet's name","prophets","Arabic"],
  ["Jafar","جعفر","Stream, small river","companions","Arabic"],
  ["Jalal","جلال","Majesty, greatness","arabic","Arabic"],
  ["Jibril","جبريل","Gabriel","quranic","Arabic"],
  ["Khalid","خالد","Everlasting","companions","Arabic"],
  ["Khalil","خليل","Close friend","quranic","Arabic"],
  ["Karim","كريم","Generous, noble","quranic","Arabic"],
  ["Luqman","لقمان","Luqman; wise figure named in the Quran","quranic","Arabic"],
  ["Mahmoud","محمود","Praiseworthy","arabic","Arabic"],
  ["Malik","مالك","Owner, master","arabic","Arabic"],
  ["Musa","موسى","Moses; prophet's name","prophets","Arabic"],
  ["Mustafa","مصطفى","Chosen, selected","arabic","Arabic"],
  ["Muadh","معاذ","Protected, sheltered","companions","Arabic"],
  ["Muhammad","محمد","Much praised","quranic","Arabic"],
  ["Mubarak","مبارك","Blessed","arabic","Arabic"],
  ["Munir","منير","Radiant, illuminating","quranic","Arabic"],
  ["Nabil","نبيل","Noble, honourable","arabic","Arabic"],
  ["Nuh","نوح","Noah; prophet's name","prophets","Arabic"],
  ["Omar","عمر","Life, long-lived","companions","Arabic"],
  ["Osman","عثمان","Uthman; name of the third Caliph","companions","Arabic"],
  ["Qasim","قاسم","One who distributes","companions","Arabic"],
  ["Rafi","رافع","One who raises","arabic","Arabic"],
  ["Rashid","رشيد","Rightly guided, wise","arabic","Arabic"],
  ["Rayyan","ريان","Well-watered; name of a gate of Paradise","arabic","Arabic"],
  ["Saad","سعد","Good fortune, happiness","companions","Arabic"],
  ["Sadiq","صادق","Truthful, sincere","quranic","Arabic"],
  ["Salah","صلاح","Righteousness, goodness","arabic","Arabic"],
  ["Salim","سليم","Safe, sound, unharmed","arabic","Arabic"],
  ["Salman","سلمان","Safe, peaceful","companions","Arabic"],
  ["Sami","سامي","Elevated, exalted","arabic","Arabic"],
  ["Samir","سمير","Companion in evening conversation","arabic","Arabic"],
  ["Sulaiman","سليمان","Solomon; prophet's name","prophets","Arabic"],
  ["Taha","طه","Quranic opening letters","quranic","Arabic"],
  ["Talha","طلحة","Name of a Companion","companions","Arabic"],
  ["Tariq","طارق","Night visitor; morning star","quranic","Arabic"],
  ["Tawfiq","توفيق","Guidance, success","arabic","Arabic"],
  ["Umar","عمر","Life, long-lived","companions","Arabic"],
  ["Usama","أسامة","Lion","companions","Arabic"],
  ["Uwais","أويس","Traditional Arabic name","arabic","Arabic"],
  ["Waleed","وليد","Newborn child","arabic","Arabic"],
  ["Yunus","يونس","Jonah; prophet's name","prophets","Arabic"],
  ["Yusuf","يوسف","Joseph; prophet's name","prophets","Arabic"],
  ["Zayd","زيد","Growth, increase","companions","Arabic"],
  ["Zakariya","زكريا","Zechariah; prophet's name","prophets","Arabic"],
  ["Zubair","زبير","Strong, firm","companions","Arabic"],
  ["Ziyad","زياد","Increase, abundance","arabic","Arabic"],
  ["Zain","زين","Beauty, adornment","arabic","Arabic"],
  ["Zaki","زكي","Pure, virtuous","quranic","Arabic"],
  ["Yamin","يمين","Right side; blessed","arabic","Arabic"],
  ["Yaqoub","يعقوب","Jacob; prophet's name","prophets","Arabic"],
  ["Bashar","بشار","Bearer of glad tidings","arabic","Arabic"],
  ["Bishr","بشر","Joy, gladness","arabic","Arabic"],
  ["Fadhl","فضل","Virtue, bounty","quranic","Arabic"],
  ["Hadi","هادي","Guide","arabic","Arabic"],
  ["Hakeem","حكيم","Wise","quranic","Arabic"],
  ["Junaid","جنيد","Traditional Arabic name","arabic","Arabic"],
  ["Kamil","كامل","Complete, perfect","arabic","Arabic"],
  ["Mazin","مازن","Rain-bearing cloud","arabic","Arabic"],
  ["Naseer","نصير","Helper, supporter","quranic","Arabic"],
  ["Nawfal","نوفل","Generous; traditional name","arabic","Arabic"],
  ["Riyad","رياض","Gardens, meadows","arabic","Arabic"],
  ["Suhail","سهيل","Canopus star; gentle","arabic","Arabic"],
  ["Tamim","تميم","Complete, strong","companions","Arabic"],
  ["Thabit","ثابت","Firm, steadfast","companions","Arabic"],
  ["Wael","وائل","One who seeks shelter","arabic","Arabic"],
  ["Wafi","وافي","Faithful, complete","arabic","Arabic"],
  ["Yahya","يحيى","He lives; living","prophets","Arabic"],
  ["Zuhair","زهير","Bright, flourishing","arabic","Arabic"]

],

girls: [

  ["Aaliyah","عالية","High, exalted","arabic","Arabic"],
  ["Aafiya","عافية","Well-being, good health","arabic","Arabic"],
  ["Abida","عابدة","Worshipper","arabic","Arabic"],
  ["Afifa","عفيفة","Chaste, virtuous","arabic","Arabic"],
  ["Aisha","عائشة","Living, alive","companions","Arabic"],
  ["Amina","آمنة","Safe, secure","companions","Arabic"],
  ["Amal","أمل","Hope","arabic","Arabic"],
  ["Amira","أميرة","Princess, leader","arabic","Arabic"],
  ["Anisa","أنيسة","Friendly, companionable","arabic","Arabic"],
  ["Asma","أسماء","Lofty, exalted","companions","Arabic"],
  ["Asiya","آسية","Asiya; righteous woman mentioned in hadith","companions","Arabic"],
  ["Aya","آية","Sign, verse","quranic","Arabic"],
  ["Aziza","عزيزة","Precious, dear","arabic","Arabic"],
  ["Basma","بسمة","Smile","arabic","Arabic"],
  ["Batool","بتول","Devoted, chaste","arabic","Arabic"],
  ["Bushra","بشرى","Good news","quranic","Arabic"],
  ["Dania","دانية","Near, close","quranic","Arabic"],
  ["Dua","دعاء","Supplication","quranic","Arabic"],
  ["Durra","درة","Pearl","arabic","Arabic"],
  ["Eman","إيمان","Faith, belief","quranic","Arabic"],
  ["Fadwa","فدوى","Self-sacrifice, devotion","arabic","Arabic"],
  ["Fahima","فهيمة","Intelligent, understanding","arabic","Arabic"],
  ["Farah","فرح","Joy, happiness","arabic","Arabic"],
  ["Fariha","فريحة","Happy, joyful","arabic","Arabic"],
  ["Fathia","فتحية","Victorious; related to opening or victory","arabic","Arabic"],
  ["Fatima","فاطمة","Traditional name; commonly linked to weaning","companions","Arabic"],
  ["Firdaus","فردوس","Paradise, garden","quranic","Arabic"],
  ["Ghada","غادة","Graceful young woman","arabic","Arabic"],
  ["Habiba","حبيبة","Beloved","arabic","Arabic"],
  ["Hafsa","حفصة","Traditional name; commonly interpreted as young lioness","companions","Arabic"],
  ["Hajar","هاجر","Hagar; mother of Ismail","prophets","Arabic"],
  ["Hala","هالة","Halo around the moon","arabic","Arabic"],
  ["Halima","حليمة","Gentle, patient","companions","Arabic"],
  ["Hana","هناء","Happiness, bliss","arabic","Arabic"],
  ["Hanan","حنان","Tenderness, compassion","quranic","Arabic"],
  ["Hasna","حسناء","Beautiful","arabic","Arabic"],
  ["Hiba","هبة","Gift","arabic","Arabic"],
  ["Huda","هدى","Guidance","quranic","Arabic"],
  ["Husna","حسنى","Most beautiful, goodness","quranic","Arabic"],
  ["Ibtisam","ابتسام","Smile","arabic","Arabic"],
  ["Ilham","إلهام","Inspiration","arabic","Arabic"],
  ["Inaya","عناية","Care, concern","arabic","Arabic"],
  ["Iman","إيمان","Faith","quranic","Arabic"],
  ["Jamila","جميلة","Beautiful","arabic","Arabic"],
  ["Jana","جنى","Harvest, fruit","quranic","Arabic"],
  ["Jannah","جنة","Garden, Paradise","quranic","Arabic"],
  ["Joud","جود","Generosity, bounty","arabic","Arabic"],
  ["Kawthar","كوثر","Abundance; name of a Quranic surah","quranic","Arabic"],
  ["Khadija","خديجة","Traditional name; early-born is a common interpretation","companions","Arabic"],
  ["Khuolud","خلود","Eternity, everlasting life","arabic","Arabic"],
  ["Khawla","خولة","Traditional Arabic name","companions","Arabic"],
  ["Kulthum","كلثوم","Traditional Arabic name","companions","Arabic"],
  ["Laila","ليلى","Night","arabic","Arabic"],
  ["Lina","لينة","Tender palm tree","quranic","Arabic"],
  ["Lubna","لبنى","Storax tree","arabic","Arabic"],
  ["Lujain","لجين","Silver","arabic","Arabic"],
  ["Maha","مها","Oryx; beautiful eyes in Arabic poetry","arabic","Arabic"],
  ["Maimuna","ميمونة","Blessed, fortunate","companions","Arabic"],
  ["Malak","ملاك","Angel","arabic","Arabic"],
  ["Manal","منال","Attainment, achievement","arabic","Arabic"],
  ["Marwa","مروة","Marwah; sacred hill in Makkah","quranic","Arabic"],
  ["Maryam","مريم","Mary; mother of Prophet Isa","quranic","Arabic"],
  ["Maysa","ميساء","Graceful walk","arabic","Arabic"],
  ["Muna","منى","Wishes, hopes","arabic","Arabic"],
  ["Munira","منيرة","Radiant, illuminating","arabic","Arabic"],
  ["Nadia","نادية","Tender, delicate","arabic","Arabic"],
  ["Naila","نائلة","One who attains","arabic","Arabic"],
  ["Najma","نجمة","Star","arabic","Arabic"],
  ["Nawal","نوال","Gift, favour","arabic","Arabic"],
  ["Nasima","نسيمة","Gentle breeze","arabic","Arabic"],
  ["Nour","نور","Light","quranic","Arabic"],
  ["Nura","نورة","Light","arabic","Arabic"],
  ["Qamar","قمر","Moon","arabic","Arabic"],
  ["Rabia","رابعة","Fourth; traditional name","companions","Arabic"],
  ["Rahma","رحمة","Mercy","quranic","Arabic"],
  ["Rania","رانية","One who gazes","arabic","Arabic"],
  ["Rasha","رشا","Young gazelle","arabic","Arabic"],
  ["Rayhana","ريحانة","Sweet basil, fragrant plant","arabic","Arabic"],
  ["Rim","ريم","White antelope","arabic","Arabic"],
  ["Ruqayya","رقية","Elevation, ascent","companions","Arabic"],
  ["Safa","صفا","Purity; Safa hill in Makkah","quranic","Arabic"],
  ["Safiya","صفية","Pure, chosen","companions","Arabic"],
  ["Sakina","سكينة","Tranquillity, peace","quranic","Arabic"],
  ["Salma","سلمى","Safe, peaceful","arabic","Arabic"],
  ["Samira","سميرة","Companion in evening conversation","arabic","Arabic"],
  ["Sara","سارة","Sarah; wife of Prophet Ibrahim","prophets","Arabic"],
  ["Shadia","شادية","One who sings or recites beautifully","arabic","Arabic"],
  ["Shifa","شفاء","Healing","quranic","Arabic"],
  ["Sidra","سدرة","Lote tree","quranic","Arabic"],
  ["Suad","سعاد","Happiness, good fortune","arabic","Arabic"],
  ["Sumayya","سمية","High, exalted","companions","Arabic"],
  ["Tasnim","تسنيم","A spring in Paradise","quranic","Arabic"],
  ["Thurayya","ثريا","The Pleiades star cluster","arabic","Arabic"],
  ["Wafa","وفاء","Loyalty, faithfulness","arabic","Arabic"],
  ["Warda","وردة","Rose","arabic","Arabic"],
  ["Yasmin","ياسمين","Jasmine","arabic","Arabic"],
  ["Yumna","يمنى","Blessed, fortunate","arabic","Arabic"],
  ["Yusra","يسرى","Ease, prosperity","quranic","Arabic"],
  ["Zahra","زهراء","Radiant, bright","arabic","Arabic"],
  ["Zainab","زينب","Traditional name; commonly associated with a fragrant tree","companions","Arabic"],
  ["Zakiyya","زكية","Pure, virtuous","quranic","Arabic"],
  ["Zubaida","زبيدة","Choice part, elite","arabic","Arabic"],
  ["Abeer","عبير","Fragrance, scent","arabic","Arabic"],
  ["Afnan","أفنان","Branches","quranic","Arabic"],
  ["Arwa","أروى","Graceful; female ibex","companions","Arabic"],
  ["Areej","أريج","Fragrance, perfume","arabic","Arabic"],
  ["Bayan","بيان","Clarity, eloquence","quranic","Arabic"],
  ["Buthaina","بثينة","Beautiful, delicate","arabic","Arabic"],
  ["Dima","ديمة","Steady gentle rain","arabic","Arabic"],
  ["Ghusun","غصون","Branches","arabic","Arabic"],
  ["Haya","حياء","Modesty, shyness","arabic","Arabic"],
  ["Hind","هند","Traditional Arabic female name","companions","Arabic"],
  ["Ihsan","إحسان","Excellence, goodness","quranic","Arabic"],
  ["Isra","إسراء","Night journey","quranic","Arabic"],
  ["Jumana","جمانة","Silver pearl","arabic","Arabic"],
  ["Kamilah","كاملة","Complete, perfect","arabic","Arabic"],
  ["Karima","كريمة","Generous, noble","arabic","Arabic"],
  ["Latifa","لطيفة","Gentle, kind","arabic","Arabic"],
  ["Lamis","لميس","Soft to the touch","arabic","Arabic"],
  ["Mahira","ماهرة","Skilful, talented","arabic","Arabic"],
  ["Misk","مسك","Musk","quranic","Arabic"],
  ["Nadira","نادرة","Rare, precious","arabic","Arabic"],
  ["Naima","نعيمة","Comfortable, blessed","arabic","Arabic"],
  ["Rabab","رباب","White cloud; traditional name","arabic","Arabic"],
  ["Raghad","رغد","Comfortable, pleasant living","quranic","Arabic"],
  ["Rawda","روضة","Garden, meadow","quranic","Arabic"],
  ["Sahar","سحر","Dawn, just before sunrise","arabic","Arabic"],
  ["Saliha","صالحة","Righteous, virtuous","arabic","Arabic"],
  ["Samar","سمر","Evening conversation","arabic","Arabic"],
  ["Shahd","شهد","Honey","arabic","Arabic"],
  ["Sundus","سندس","Fine silk","quranic","Arabic"],
  ["Tahira","طاهرة","Pure, clean","arabic","Arabic"],
  ["Taqwa","تقوى","God-consciousness, piety","quranic","Arabic"],
  ["Widad","وداد","Love, affection","arabic","Arabic"],
  ["Yaquta","ياقوتة","Ruby, precious gem","arabic","Arabic"],
  ["Zahira","ظاهرة","Bright, shining","arabic","Arabic"],
  ["Amani","أماني","Wishes, aspirations","quranic","Arabic"],
  ["Amatullah","أمة الله","Female servant of Allah","arabic","Arabic"],
  ["Barakah","بركة","Blessing","arabic","Arabic"],
  ["Hafiza","حافظة","Guardian; one who memorises","arabic","Arabic"],
  ["Madiha","مادحة","One who praises","arabic","Arabic"],
  ["Nusayba","نسيبة","Name of a female Companion","companions","Arabic"],
  ["Ramla","رملة","Sand; name of a female Companion","companions","Arabic"],
  ["Rufaida","رفيدة","Name of an early Muslim woman","companions","Arabic"],
  ["Salwa","سلوى","Comfort, consolation","quranic","Arabic"],
  ["Sawsan","سوسن","Lily flower","arabic","Arabic"],
  ["Tayyiba","طيبة","Good, pure","arabic","Arabic"],
  ["Ulfah","ألفة","Affection, friendship","arabic","Arabic"],
  ["Wajiha","وجيهة","Distinguished, respected","arabic","Arabic"],
  ["Zamzam","زمزم","The sacred well in Makkah","arabic","Arabic"]

]

};


/* =========================================================
   2. PAGE NAVIGATION

   This version correctly handles HTML hidden attributes.
========================================================= */

let currentNamesType = "boys";
let previousNamesType = "boys";

function setPageVisibility(id, visible) {
  const page = document.getElementById(id);

  if (!page) return;

  page.hidden = !visible;
  page.style.display = visible ? "block" : "none";
}

function showNamesPage(type) {

  if (!namesDatabase[type]) return;

  currentNamesType = type;

  setPageVisibility("namesHomePage", false);
  setPageVisibility("boyNamesPage", type === "boys");
  setPageVisibility("girlNamesPage", type === "girls");
  setPageVisibility("nameDetailsPage", false);

  renderNames(type);

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

function showHomePage() {

  setPageVisibility("namesHomePage", true);
  setPageVisibility("boyNamesPage", false);
  setPageVisibility("girlNamesPage", false);
  setPageVisibility("nameDetailsPage", false);

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });
}

function closeNameDetails() {
  showNamesPage(previousNamesType);
}


/* =========================================================
   3. NAME CARD RENDERING
========================================================= */

function renderNames(type) {

  const isBoy = type === "boys";

  const list = document.getElementById(
    isBoy ? "boyNamesList" : "girlNamesList"
  );

  const searchInput = document.getElementById(
    isBoy ? "boyNameSearch" : "girlNameSearch"
  );

  const countElement = document.getElementById(
    isBoy ? "boyNamesCount" : "girlNamesCount"
  );

  const emptyState = document.getElementById(
    isBoy ? "boyEmptyState" : "girlEmptyState"
  );

  if (!list) return;

  const searchTerm = searchInput
    ? searchInput.value.trim().toLowerCase()
    : "";

  const page = document.getElementById(
    isBoy ? "boyNamesPage" : "girlNamesPage"
  );

  const activeFilter = page
    ? page.querySelector(".filter-chip.active")
    : null;

  const filter = activeFilter
    ? activeFilter.dataset.filter
    : "all";

  const filteredNames = namesDatabase[type].filter(name => {

    const [english, arabic, meaning, category] = name;

    const matchesSearch =
      english.toLowerCase().includes(searchTerm) ||
      arabic.includes(searchTerm) ||
      meaning.toLowerCase().includes(searchTerm);

    const matchesFilter =
      filter === "all" || category === filter;

    return matchesSearch && matchesFilter;

  });

  list.innerHTML = "";

  filteredNames.forEach((name, index) => {

    const [english, arabic, meaning] = name;

    const card = document.createElement("button");

    card.type = "button";
    card.className = "name-card";

    card.innerHTML = `
      <span class="name-card-number">${index + 1}</span>

      <span class="name-card-main">
        <span class="name-card-title">
          ${escapeHTML(english)}
        </span>

        <span class="name-card-meaning">
          ${escapeHTML(meaning)}
        </span>
      </span>

      <span class="name-card-arabic" dir="rtl">
        ${escapeHTML(arabic)}
      </span>

      <span class="name-card-arrow">›</span>
    `;

    card.addEventListener("click", () => {
      openNameDetails(type, english);
    });

    list.appendChild(card);

  });

  if (countElement) {
    countElement.textContent =
      `${filteredNames.length} ${filteredNames.length === 1 ? "Name" : "Names"}`;
  }

  if (emptyState) {
    emptyState.hidden = filteredNames.length !== 0;
    emptyState.style.display =
      filteredNames.length !== 0 ? "none" : "block";
  }

}


/* =========================================================
   4. SEARCH
========================================================= */

function searchNames(type) {
  renderNames(type);
}

function clearNameSearch(inputId) {

  const input = document.getElementById(inputId);

  if (!input) return;

  input.value = "";

  const type = inputId === "boyNameSearch"
    ? "boys"
    : "girls";

  renderNames(type);
}


/* =========================================================
   5. FILTER BUTTONS

   Each page has its own independent filters.
========================================================= */

function setupNameFilters() {

  document.querySelectorAll(".filter-chip").forEach(chip => {

    chip.addEventListener("click", () => {

      const page = chip.closest(".names-list-page");

      if (!page) return;

      page.querySelectorAll(".filter-chip").forEach(item => {
        item.classList.remove("active");
      });

      chip.classList.add("active");

      const type = page.id === "boyNamesPage"
        ? "boys"
        : "girls";

      renderNames(type);

    });

  });

}


/* =========================================================
   6. NAME DETAILS
========================================================= */

function openNameDetails(type, name) {

  const selected = namesDatabase[type].find(item =>
    item[0].toLowerCase() === name.toLowerCase()
  );

  if (!selected) return;

  previousNamesType = type;

  const [
    english,
    arabic,
    meaning,
    category,
    origin
  ] = selected;

  setPageVisibility("namesHomePage", false);
  setPageVisibility("boyNamesPage", false);
  setPageVisibility("girlNamesPage", false);
  setPageVisibility("nameDetailsPage", true);

  const categoryLabels = {

    quranic: "Qur'anic name",

    prophets: "Name of a Prophet",

    companions: "Companion or early Muslim figure",

    arabic: "Arabic name"

  };

  document.getElementById("detailCategory").textContent =
    categoryLabels[category] || "Islamic name";

  document.getElementById("detailArabic").textContent = arabic;

  document.getElementById("detailName").textContent = english;

  document.getElementById("detailMeaning").textContent = meaning;

  document.getElementById("detailMeaningFull").textContent =
    `${english} is commonly understood to mean: ${meaning}.`;

  document.getElementById("detailOrigin").textContent = origin;

  document.getElementById("detailPronunciation").textContent = english;

  document.getElementById("detailType").textContent =
    type === "boys" ? "Boy's name" : "Girl's name";

  let description = "";

  if (category === "quranic") {

    description =
      "This name is associated with a word, expression or name found in the Holy Quran.";

  } else if (category === "prophets") {

    description =
      "This name is associated with one of Allah's Prophets.";

  } else if (category === "companions") {

    description =
      "This name is associated with a Companion or an early Muslim figure.";

  } else {

    description =
      "This is an Arabic name with a commonly given meaning and cultural heritage.";

  }

  document.getElementById("detailDescription").textContent = description;

  updateFavoriteButton(english, type);

  window.scrollTo({
    top: 0,
    behavior: "smooth"
  });

}


/* =========================================================
   7. FAVOURITES STORAGE
========================================================= */

function getFavorites() {

  try {

    return JSON.parse(
      localStorage.getItem("iqranixFavoriteNames")
    ) || [];

  } catch (error) {

    return [];

  }

}

function saveFavorites(favorites) {

  try {

    localStorage.setItem(
      "iqranixFavoriteNames",
      JSON.stringify(favorites)
    );

  } catch (error) {

    showNamesToast("Unable to save favourites on this device.");

  }

}

function updateFavoriteButton(name, type) {

  const button = document.getElementById("favoriteNameBtn");

  if (!button) return;

  const favorites = getFavorites();

  const exists = favorites.some(item =>
    item.name === name && item.type === type
  );

  button.innerHTML = exists
    ? `<i class="fa-solid fa-heart"></i><span>Added to Favorites</span>`
    : `<i class="fa-regular fa-heart"></i><span>Add to Favorites</span>`;

  button.classList.toggle("is-favorite", exists);

  button.setAttribute(
    "aria-label",
    exists ? "Remove from favorites" : "Add to favorites"
  );

  button.onclick = () => toggleFavorite(name, type);

}

function toggleFavorite(name, type) {

  let favorites = getFavorites();

  const exists = favorites.some(item =>
    item.name === name && item.type === type
  );

  if (exists) {

    favorites = favorites.filter(item =>
      !(item.name === name && item.type === type)
    );

    showNamesToast("Removed from favorites");

  } else {

    favorites.push({
      name: name,
      type: type
    });

    showNamesToast("Added to favorites");

  }

  saveFavorites(favorites);

  updateFavoriteButton(name, type);

}


/* =========================================================
   8. TOAST NOTIFICATIONS
========================================================= */

function showNamesToast(message) {

  const toast = document.getElementById("namesToast");

  if (!toast) return;

  toast.textContent = message;

  toast.classList.add("show");

  clearTimeout(window.iqranixToastTimer);

  window.iqranixToastTimer = setTimeout(() => {

    toast.classList.remove("show");

  }, 2300);

}


/* =========================================================
   9. SAFE TEXT DISPLAY
========================================================= */

function escapeHTML(value) {

  return String(value).replace(/[&<>"']/g, character => ({

    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#039;"

  })[character]);

}


/* =========================================================
   10. INITIALISE EVERYTHING
========================================================= */

document.addEventListener("DOMContentLoaded", () => {

  const boySearch = document.getElementById("boyNameSearch");

  const girlSearch = document.getElementById("girlNameSearch");

  if (boySearch) {

    boySearch.addEventListener("input", () => {
      searchNames("boys");
    });

  }

  if (girlSearch) {

    girlSearch.addEventListener("input", () => {
      searchNames("girls");
    });

  }

  setupNameFilters();

  // Start on the home screen
  showHomePage();

});
