
/* =====================================================
   FAQ ACCORDION INTERACTION
===================================================== */

.faq-question {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 15px;

    width: 100%;
    padding: 0;

    border: none;
    background: transparent;

    color: var(--sapphire-dark);
    font-family: inherit;
    font-size: 17px;
    font-weight: 700;
    line-height: 1.65;
    text-align: left;

    cursor: pointer;
}

.faq-question:focus-visible {
    outline: 2px solid var(--gold);
    outline-offset: 5px;
    border-radius: 3px;
}

.faq-question::before {
    content: "";
    flex-shrink: 0;
    width: 4px;
    height: 4px;
    border-radius: 50%;
    background: var(--gold);
}

.faq-question .faq-indicator {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;

    width: 28px;
    height: 28px;

    border: 1px solid var(--gold-light);
    border-radius: 50%;

    color: var(--gold);
    font-size: 20px;
    font-weight: 400;

    transition: transform 0.25s ease;
}

.faq-item.active .faq-question {
    color: var(--sapphire);
}

.faq-item.active .faq-indicator {
    transform: rotate(45deg);
    background: var(--sapphire-light);
    border-color: var(--sapphire-light);
}

.faq-answer {
    padding-top: 4px;
}

.faq-answer[hidden] {
    display: none;
}

@media (max-width: 600px) {

    .faq-question {
        font-size: 16px;
    }

    .faq-question .faq-indicator {
        width: 26px;
        height: 26px;
        font-size: 19px;
    }
}

@media (max-width: 360px) {

    .faq-question {
        font-size: 15px;
    }
}
