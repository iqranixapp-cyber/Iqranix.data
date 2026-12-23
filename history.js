/* ============================================================
   IQRANIX — ISLAMIC HISTORY
   Main application controller
   File: history.js

   Content is supplied by history-data.js.
   Expected global: window.IQRANIX_HISTORY
============================================================ */

"use strict";

(() => {
    const DATA = window.IQRANIX_HISTORY || {
        categories: [],
        articles: [],
        library: []
    };

    const $ = (selector, root = document) => root.querySelector(selector);
    const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

    const STORAGE_KEYS = {
        bookmarks: "iqranix_history_bookmarks_v1",
        progress: "iqranix_history_progress_v1"
    };

    const state = {
        view: "home",
        categoryId: null,
        subcategoryId: null,
        articleId: null,
        libraryFilter: "all",
        previousView: "home",
        searchOpen: false
    };

    const views = {
        home: "#historyHome",
        category: "#historyCategoryView",
        topic: "#historyTopicView",
        article: "#historyArticleView",
        library: "#historyLibraryView",
        bookmarks: "#historyBookmarksView"
    };

    function safeRead(key, fallback) {
        try {
            const value = localStorage.getItem(key);
            return value ? JSON.parse(value) : fallback;
        } catch {
            return fallback;
        }
    }

    function safeWrite(key, value) {
        try {
            localStorage.setItem(key, JSON.stringify(value));
        } catch (error) {
            console.warn("IQRANIX History: storage unavailable.", error);
        }
    }

    function getBookmarks() {
        const value = safeRead(STORAGE_KEYS.bookmarks, []);
        return Array.isArray(value) ? value : [];
    }

    function getProgress() {
        const value = safeRead(STORAGE_KEYS.progress, {});
        return value && typeof value === "object" ? value : {};
    }

    function escapeHTML(value) {
        return String(value ?? "").replace(/[&<>"']/g, char => ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;"
        })[char]);
    }

    function toast(message) {
        const element = $("#historyToast");
        if (!element) return;

        element.textContent = message;
        element.classList.add("show");

        clearTimeout(toast.timer);
        toast.timer = setTimeout(() => {
            element.classList.remove("show");
        }, 2600);
    }

    function categoryById(id) {
        return (DATA.categories || []).find(item => item.id === id);
    }

    function articleById(id) {
        return (DATA.articles || []).find(item => item.id === id);
    }

    function allSubcategories(category) {
        return category?.subcategories || [];
    }

    function findSubcategory(category, subcategoryId) {
        return allSubcategories(category).find(item => item.id === subcategoryId);
    }

    function getArticlesForSubcategory(categoryId, subcategoryId) {
        return (DATA.articles || []).filter(article =>
            article.categoryId === categoryId &&
            article.subcategoryId === subcategoryId
        );
    }

    function getArticleByTopic(categoryId, subcategoryId, topicId) {
        return getArticlesForSubcategory(categoryId, subcategoryId)
            .find(article => article.topicId === topicId || article.id === topicId);
    }

    function setView(view, options = {}) {
        if (!views[view]) return;

        state.view = view;

        Object.entries(views).forEach(([name, selector]) => {
            const element = $(selector);
            if (element) element.classList.toggle("active", name === view);
        });

        $$(".mobile-action").forEach(button => button.classList.remove("active"));

        const activeMap = {
            home: "#mobileHomeBtn",
            category: "#mobileExploreBtn",
            topic: "#mobileExploreBtn",
            article: "#mobileExploreBtn",
            library: "#mobileLibraryBtn",
            bookmarks: "#mobileSavedBtn"
        };

        const activeButton = $(activeMap[view]);
        if (activeButton) activeButton.classList.add("active");

        if (!options.keepScroll) {
            window.scrollTo({ top: 0, behavior: "smooth" });
        }

        closeSearch();
    }

    function openHome() {
        state.categoryId = null;
        state.subcategoryId = null;
        state.articleId = null;
        setView("home");
    }

    function openCategory(categoryId) {
        const category = categoryById(categoryId);

        if (!category) {
            toast("This collection is not available yet.");
            return;
        }

        state.categoryId = categoryId;
        state.subcategoryId = null;
        state.articleId = null;

        $("#detailCategoryNumber").textContent =
            `COLLECTION ${String(category.number || "").padStart(2, "0")}`;

        $("#detailCategoryTitle").textContent = category.title || "";
        $("#detailCategoryDescription").textContent = category.description || "";

        $("#categoryBreadcrumb").textContent =
            `HISTORY / ${category.title || "COLLECTION"}`.toUpperCase();

        const hero = $("#categoryDetailHero");
        if (hero && category.image) {
            hero.style.backgroundImage =
                `linear-gradient(90deg, rgba(7,23,47,.97), rgba(7,23,47,.7)), url("${category.image}")`;
        }

        renderSubcategories(category);
        setView("category");
    }

    function renderSubcategories(category) {
        const container = $("#historySubcategories");
        if (!container) return;

        const items = allSubcategories(category);

        if (!items.length) {
            container.innerHTML = emptyState(
                "More discoveries are coming",
                "This collection is being prepared. Its detailed topics will appear here."
            );
            return;
        }

        container.innerHTML = items.map((item, index) => `
            <button class="subcategory-card"
                type="button"
                data-subcategory="${escapeHTML(item.id)}">

                <span class="subcategory-card-icon">
                    <i class="${escapeHTML(item.icon || "fa-solid fa-book-open")}"></i>
                </span>

                <span>
                    <h3>${escapeHTML(item.title)}</h3>
                    <p>${escapeHTML(item.description || "")}</p>
                </span>

                <i class="fa-solid fa-chevron-right"></i>
            </button>
        `).join("");

        $$("[data-subcategory]", container).forEach(button => {
            button.addEventListener("click", () => {
                openSubcategory(category.id, button.dataset.subcategory);
            });
        });
    }

    function openSubcategory(categoryId, subcategoryId) {
        const category = categoryById(categoryId);
        const subcategory = findSubcategory(category, subcategoryId);

        if (!category || !subcategory) {
            toast("This topic is not available yet.");
            return;
        }

        state.categoryId = categoryId;
        state.subcategoryId = subcategoryId;

        $("#topicTitle").textContent = subcategory.title;
        $("#topicDescription").textContent = subcategory.description || "";
        $("#topicBreadcrumb").textContent =
            `${category.title} / ${subcategory.title}`.toUpperCase();

        renderTopics(categoryId, subcategoryId);
        setView("topic");
    }

    function renderTopics(categoryId, subcategoryId) {
        const container = $("#historyTopicList");
        if (!container) return;

        const articles = getArticlesForSubcategory(categoryId, subcategoryId);
        const category = categoryById(categoryId);
        const subcategory = findSubcategory(category, subcategoryId);

        const configuredTopics = subcategory?.topics || [];

        const topics = configuredTopics.length
            ? configuredTopics.map(topic => {
                const article = articles.find(item =>
                    item.topicId === topic.id || item.id === topic.id
                );
                return { ...topic, articleId: article?.id || null };
            })
            : articles.map(article => ({
                id: article.topicId || article.id,
                title: article.title,
                description: article.subtitle || article.summary || "",
                articleId: article.id
            }));

        if (!topics.length) {
            container.innerHTML = emptyState(
                "Articles are being prepared",
                "Detailed historical topics will be added to this collection."
            );
            return;
        }

        container.innerHTML = topics.map(topic => `
            <button class="topic-card"
                type="button"
                data-topic="${escapeHTML(topic.id)}"
                data-article="${escapeHTML(topic.articleId || "")}">

                <span class="subcategory-card-icon">
                    <i class="fa-solid fa-scroll"></i>
                </span>

                <span>
                    <h3>${escapeHTML(topic.title)}</h3>
                    <p>${escapeHTML(topic.description || "Explore this historical subject.")}</p>
                </span>

                <i class="fa-solid fa-arrow-right"></i>
            </button>
        `).join("");

        $$("[data-topic]", container).forEach(button => {
            button.addEventListener("click", () => {
                const articleId = button.dataset.article;

                if (articleId) {
                    openArticle(articleId);
                    return;
                }

                const article = getArticleByTopic(
                    categoryId,
                    subcategoryId,
                    button.dataset.topic
                );

                if (article) {
                    openArticle(article.id);
                } else {
                    toast("The detailed article will be added soon.");
                }
            });
        });
    }

    function openArticle(articleId) {
        const article = articleById(articleId);

        if (!article) {
            toast("This article is not available yet.");
            return;
        }

        state.articleId = articleId;

        $("#articleCategoryLabel").textContent =
            article.categoryLabel || categoryById(article.categoryId)?.title || "ISLAMIC HISTORY";

        $("#articleTitle").textContent = article.title || "";
        $("#articleSubtitle").textContent = article.subtitle || article.summary || "";
        $("#articleDate").textContent = article.dateLabel || "Historical account";
        $("#articleReadingTime").textContent =
            article.readingTime || estimateReadingTime(article.content);

        renderArticleCover(article);
        renderArticleBody(article);
        renderSources(article);
        renderRelatedArticles(article);
        updateBookmarkButton(articleId);

        setView("article");

        const progress = getProgress();
        progress[articleId] = {
            openedAt: new Date().toISOString(),
            completed: false
        };
        safeWrite(STORAGE_KEYS.progress, progress);
    }

    function estimateReadingTime(content) {
        const text = typeof content === "string"
            ? content.replace(/<[^>]*>/g, " ")
            : "";

        const words = text.trim().split(/\s+/).filter(Boolean).length;
        return `${Math.max(1, Math.ceil(words / 220))} min read`;
    }

    function renderArticleCover(article) {
        const cover = $("#articleCover");
        if (!cover) return;

        if (!article.image) {
            cover.innerHTML = "";
            cover.style.display = "none";
            return;
        }

        cover.style.display = "block";
        cover.innerHTML = `
            <img src="${escapeHTML(article.image)}"
                alt="${escapeHTML(article.imageAlt || article.title)}"
                loading="lazy">
        `;
    }

    function renderArticleBody(article) {
        const body = $("#articleBody");
        const nav = $("#articleContentsNav");

        if (!body) return;

        // Article content is authored and maintained in history-data.js.
        // Do not insert untrusted user-generated HTML into this field.
        body.innerHTML = article.content || `
            <div class="empty-state">
                <i class="fa-solid fa-book-open"></i>
                <h3>Article in preparation</h3>
                <p>The detailed historical account will be published here.</p>
            </div>
        `;

        const headings = $$("h2, h3", body);

        headings.forEach((heading, index) => {
            if (!heading.id) heading.id = `history-article-section-${index + 1}`;
        });

        if (nav) {
            nav.innerHTML = headings.length
                ? headings.map(heading => `
                    <a href="#${escapeHTML(heading.id)}">
                        ${escapeHTML(heading.textContent)}
                    </a>
                `).join("")
                : `<span class="search-empty">Sections will appear here.</span>`;

            $$("a", nav).forEach(link => {
                link.addEventListener("click", event => {
                    event.preventDefault();
                    const target = document.getElementById(
                        link.getAttribute("href").slice(1)
                    );
                    target?.scrollIntoView({ behavior: "smooth", block: "start" });
                });
            });
        }
    }

    function renderSources(article) {
        const container = $("#articleSourcesList");
        if (!container) return;

        const sources = Array.isArray(article.sources) ? article.sources : [];

        if (!sources.length) {
            container.innerHTML = `
                <div class="empty-state">
                    <i class="fa-solid fa-book"></i>
                    <h3>References being compiled</h3>
                    <p>Verified sources and further reading will be listed here.</p>
                </div>
            `;
            return;
        }

        container.innerHTML = sources.map(source => `
            <div class="source-item">
                <i class="fa-solid fa-book-open"></i>
                <div>
                    <strong>${escapeHTML(source.title || "Reference")}</strong>
                    <small>${escapeHTML(source.author || "")}
                        ${source.publisher ? " · " + escapeHTML(source.publisher) : ""}
                        ${source.note ? " · " + escapeHTML(source.note) : ""}
                    </small>
                    ${source.url ? `
                        <a href="${escapeHTML(source.url)}"
                           target="_blank"
                           rel="noopener noreferrer">
                           VIEW SOURCE <i class="fa-solid fa-arrow-up-right-from-square"></i>
                        </a>
                    ` : ""}
                </div>
            </div>
        `).join("");
    }

    function renderRelatedArticles(article) {
        const container = $("#relatedArticlesList");
        if (!container) return;

        const relatedIds = Array.isArray(article.related) ? article.related : [];
        const related = relatedIds.map(articleById).filter(Boolean);

        if (!related.length) {
            container.innerHTML = "";
            return;
        }

        container.innerHTML = related.map(item => `
            <button class="topic-card"
                type="button"
                data-related-article="${escapeHTML(item.id)}">
                <span class="subcategory-card-icon">
                    <i class="fa-solid fa-book-open"></i>
                </span>
                <span>
                    <h3>${escapeHTML(item.title)}</h3>
                    <p>${escapeHTML(item.subtitle || item.summary || "")}</p>
                </span>
                <i class="fa-solid fa-arrow-right"></i>
            </button>
        `).join("");

        $$("[data-related-article]", container).forEach(button => {
            button.addEventListener("click", () => {
                openArticle(button.dataset.relatedArticle);
            });
        });
    }

    function isBookmarked(articleId) {
        return getBookmarks().includes(articleId);
    }

    function updateBookmarkButton(articleId) {
        const button = $("#articleBookmarkBtn");
        if (!button) return;

        const saved = isBookmarked(articleId);
        button.innerHTML = saved
            ? '<i class="fa-solid fa-bookmark"></i>'
            : '<i class="fa-regular fa-bookmark"></i>';

        button.setAttribute("aria-label",
            saved ? "Remove bookmark" : "Bookmark article");
    }

    function toggleBookmark() {
        if (!state.articleId) return;

        const bookmarks = getBookmarks();
        const index = bookmarks.indexOf(state.articleId);

        if (index >= 0) {
            bookmarks.splice(index, 1);
            toast("Removed from saved discoveries.");
        } else {
            bookmarks.unshift(state.articleId);
            toast("Article saved to your library.");
        }

        safeWrite(STORAGE_KEYS.bookmarks, bookmarks);
        updateBookmarkButton(state.articleId);
    }

    function emptyState(title, description) {
        return `
            <div class="empty-state">
                <i class="fa-solid fa-book-open"></i>
                <h3>${escapeHTML(title)}</h3>
                <p>${escapeHTML(description)}</p>
            </div>
        `;
    }

    function openLibrary() {
        state.previousView = state.view;
        renderLibrary();
        setView("library");
    }

    function renderLibrary() {
        const container = $("#historyLibraryContent");
        if (!container) return;

        const items = (DATA.library || []).filter(item =>
            state.libraryFilter === "all" ||
            item.type === state.libraryFilter
        );

        if (!items.length) {
            container.innerHTML = emptyState(
                "Reference collection coming soon",
                "Verified books, publishers and digital research collections will be listed here."
            );
            return;
        }

        container.innerHTML = items.map(item => `
            <div class="library-source-card">
                <span class="source-type">${escapeHTML((item.type || "SOURCE").replace(/-/g, " ").toUpperCase())}</span>
                <h3>${escapeHTML(item.title)}</h3>
                <p>${escapeHTML(item.description || "")}</p>
                ${item.url ? `
                    <a href="${escapeHTML(item.url)}"
                       target="_blank"
                       rel="noopener noreferrer">
                        EXPLORE SOURCE
                        <i class="fa-solid fa-arrow-up-right-from-square"></i>
                    </a>
                ` : ""}
            </div>
        `).join("");
    }

    function openBookmarks() {
        renderBookmarks();
        setView("bookmarks");
    }

    function renderBookmarks() {
        const container = $("#savedHistoryArticles");
        if (!container) return;

        const saved = getBookmarks();
        const articles = saved.map(articleById).filter(Boolean);

        if (!articles.length) {
            container.innerHTML = emptyState(
                "Your library is waiting",
                "Bookmark historical articles to find them here whenever you return."
            );
            return;
        }

        container.innerHTML = articles.map(article => `
            <button class="saved-article-card"
                type="button"
                data-saved-article="${escapeHTML(article.id)}">
                <span class="subcategory-card-icon">
                    <i class="fa-regular fa-bookmark"></i>
                </span>
                <span>
                    <h3>${escapeHTML(article.title)}</h3>
                    <p>${escapeHTML(article.subtitle || article.summary || "")}</p>
                </span>
                <i class="fa-solid fa-arrow-right"></i>
            </button>
        `).join("");

        $$("[data-saved-article]", container).forEach(button => {
            button.addEventListener("click", () => {
                openArticle(button.dataset.savedArticle);
            });
        });
    }

    function openSearch() {
        const panel = $("#historySearchPanel");
        if (!panel) return;

        panel.hidden = false;
        state.searchOpen = true;
        setTimeout(() => $("#historySearchInput")?.focus(), 50);
    }

    function closeSearch() {
        const panel = $("#historySearchPanel");
        if (panel) panel.hidden = true;
        state.searchOpen = false;
    }

    function searchHistory(query) {
        const container = $("#historySearchResults");
        if (!container) return;

        const term = query.trim().toLocaleLowerCase();

        if (!term) {
            container.innerHTML = "";
            return;
        }

        const results = [];

        (DATA.categories || []).forEach(category => {
            const text = `${category.title} ${category.description || ""}`;
            if (text.toLocaleLowerCase().includes(term)) {
                results.push({
                    type: "category",
                    id: category.id,
                    title: category.title,
                    description: "Historical collection"
                });
            }

            allSubcategories(category).forEach(subcategory => {
                const subText = `${subcategory.title} ${subcategory.description || ""}`;
                if (subText.toLocaleLowerCase().includes(term)) {
                    results.push({
                        type: "subcategory",
                        categoryId: category.id,
                        id: subcategory.id,
                        title: subcategory.title,
                        description: category.title
                    });
                }
            });
        });

        (DATA.articles || []).forEach(article => {
            const text = [
                article.title,
                article.subtitle,
                article.summary,
                article.searchTerms
            ].join(" ").toLocaleLowerCase();

            if (text.includes(term)) {
                results.push({
                    type: "article",
                    id: article.id,
                    title: article.title,
                    description: article.categoryLabel || "Historical article"
                });
            }
        });

        const unique = [];
        const seen = new Set();

        results.forEach(result => {
            const key = `${result.type}:${result.id}`;
            if (!seen.has(key)) {
                seen.add(key);
                unique.push(result);
            }
        });

        if (!unique.length) {
            container.innerHTML = `<div class="search-empty">No matching historical topics found.</div>`;
            return;
        }

        container.innerHTML = unique.slice(0, 25).map(result => `
            <button class="search-result"
                type="button"
                data-result-type="${escapeHTML(result.type)}"
                data-result-id="${escapeHTML(result.id)}"
                data-result-category="${escapeHTML(result.categoryId || "")}">
                <span>
                    <strong>${escapeHTML(result.title)}</strong>
                    <small>${escapeHTML(result.description)}</small>
                </span>
                <i class="fa-solid fa-arrow-right"></i>
            </button>
        `).join("");

        $$(".search-result", container).forEach(button => {
            button.addEventListener("click", () => {
                const type = button.dataset.resultType;
                const id = button.dataset.resultId;

                closeSearch();

                if (type === "category") openCategory(id);
                if (type === "subcategory") {
                    openSubcategory(button.dataset.resultCategory, id);
                }
                if (type === "article") openArticle(id);
            });
        });
    }

    function bindEvents() {
        $("#historyBack")?.addEventListener("click", () => {
            if (state.view === "article") {
                setView("topic");
            } else if (state.view === "topic") {
                setView("category");
            } else if (state.view === "category" ||
                       state.view === "library" ||
                       state.view === "bookmarks") {
                openHome();
            } else {
                if (history.length > 1) history.back();
                else window.location.href = "index.html";
            }
        });

        $("#exploreHistoryBtn")?.addEventListener("click", () => {
            $("#historyCategories")?.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });
        });

        $$("[data-category]").forEach(button => {
            button.addEventListener("click", () => {
                openCategory(button.dataset.category);
            });
        });

        $("#categoryBackBtn")?.addEventListener("click", openHome);

        $("#topicBackBtn")?.addEventListener("click", () => {
            setView("category");
        });

        $("#articleBackBtn")?.addEventListener("click", () => {
            setView("topic");
        });

        $("#articleBookmarkBtn")?.addEventListener("click", toggleBookmark);

        $("#openReferenceLibrary")?.addEventListener("click", openLibrary);
        $("#libraryBackBtn")?.addEventListener("click", openHome);
        $("#bookmarksBackBtn")?.addEventListener("click", openHome);

        $("#historySearchToggle")?.addEventListener("click", () => {
            if (state.searchOpen) closeSearch();
            else openSearch();
        });

        $("#historySearchClear")?.addEventListener("click", () => {
            const input = $("#historySearchInput");
            if (input) input.value = "";
            $("#historySearchResults").innerHTML = "";
            input?.focus();
        });

        $("#historySearchInput")?.addEventListener("input", event => {
            searchHistory(event.target.value);
        });

        document.addEventListener("keydown", event => {
            if (event.key === "Escape") closeSearch();

            if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
                event.preventDefault();
                openSearch();
            }
        });

        $("#historyBookmarks")?.addEventListener("click", openBookmarks);

        $("#mobileHomeBtn")?.addEventListener("click", openHome);

        $("#mobileExploreBtn")?.addEventListener("click", () => {
            if (state.categoryId) {
                openCategory(state.categoryId);
            } else {
                $("#historyCategories")?.scrollIntoView({
                    behavior: "smooth",
                    block: "start"
                });
            }
        });

        $("#mobileLibraryBtn")?.addEventListener("click", openLibrary);
        $("#mobileSavedBtn")?.addEventListener("click", openBookmarks);

        $$(".library-filter-button").forEach(button => {
            button.addEventListener("click", () => {
                state.libraryFilter = button.dataset.filter || "all";

                $$(".library-filter-button").forEach(item =>
                    item.classList.toggle("active", item === button)
                );

                renderLibrary();
            });
        });
    }

    function init() {
        const year = $("#historyYear");
        if (year) year.textContent = new Date().getFullYear();

        bindEvents();

        // If data is added after the UI script, this controller can be
        // initialized again by calling window.IQRANIXHistory.refresh().
        renderLibrary();

        requestAnimationFrame(() => {
            $("#historyLoader")?.classList.add("is-hidden");
        });
    }

    window.IQRANIXHistory = {
        openHome,
        openCategory,
        openSubcategory,
        openArticle,
        openLibrary,
        openBookmarks,
        searchHistory,
        refresh() {
            renderLibrary();
            if (state.view === "bookmarks") renderBookmarks();
            if (state.view === "category") {
                const category = categoryById(state.categoryId);
                if (category) renderSubcategories(category);
            }
        },
        getState: () => ({ ...state })
    };

    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", init, { once: true });
    } else {
        init();
    }
})();
