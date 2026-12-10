
/* =========================================================
   IQRANIX — ISLAMIC CIVILISATIONS
   PART 1: HISTORICAL DATABASE

   Each entry contains:
   - Historical overview
   - Background and governance
   - Major achievements
   - Scholars and knowledge
   - Discoveries and contributions
   - Architecture
   - Timeline
   - Legacy
   - References
========================================================= */

const CIVILISATIONS_DATA = {

    rashidun: {
        title: "The Rashidun Caliphate",
        period: "632–661 CE",
        subtitle: "The era of the Rightly Guided Caliphs",
        location: "Arabian Peninsula, the Levant, Egypt, Iraq and Persia",
        capital: "Madinah; later, Kufa",

        overview: `
            The Rashidun Caliphate was the first caliphate established
            after the passing of Prophet Muhammad ﷺ in 632 CE. It was
            governed by the four caliphs known in Sunni Islamic tradition
            as the Rightly Guided Caliphs: Abu Bakr al-Siddiq, Umar ibn
            al-Khattab, Uthman ibn Affan and Ali ibn Abi Talib.

            This period was foundational in the political, administrative
            and social development of the early Muslim community. The
            Muslim state expanded beyond Arabia into territories formerly
            governed by the Byzantine and Sasanian empires.

            The era also witnessed the preservation and standardisation
            of the Qur'anic text, the development of public administration,
            and the establishment of important centres of Muslim learning.
        `,

        background: `
            Following the death of Prophet Muhammad ﷺ, the Muslim
            community faced the important question of leadership.

            Abu Bakr was selected as the first caliph. His leadership
            focused on preserving the unity of the Muslim community
            and addressing the Ridda movements, which challenged the
            authority of Madinah.

            Umar ibn al-Khattab succeeded him and presided over a period
            of major territorial expansion and administrative organisation.
            Uthman ibn Affan later oversaw the preparation and distribution
            of standardised copies of the Qur'anic text. Ali ibn Abi Talib
            became the fourth caliph during a period of serious internal
            political conflict.

            The period ended in 661 CE, after Ali's assassination and
            the establishment of Umayyad rule under Mu'awiya ibn Abi Sufyan.
        `,

        governance: `
            The early caliphate developed systems of consultation,
            provincial administration and public responsibility.

            Umar is particularly associated with the organisation of
            the diwan, a register used in the administration of stipends
            and military allowances. Provincial governors and officials
            were appointed to administer expanding territories.

            The early Muslim state also developed public financial
            administration through the Bayt al-Mal, the public treasury.
            Revenue sources included zakat, land taxation and other
            forms of public income recognised in the administration
            of the period.

            The exact institutions and practices developed over time
            and should not be understood as an identical modern system.
        `,

        achievements: [
            {
                title: "Preservation of the Qur'anic text",
                text: `
                    During Abu Bakr's caliphate, the Qur'an was collected
                    into a compiled manuscript following the deaths of
                    many Qur'an reciters. During Uthman's caliphate,
                    standardised copies were prepared and distributed
                    to major Muslim centres to help maintain consistency
                    in recitation and written transmission.
                `
            },
            {
                title: "Expansion of the Muslim state",
                text: `
                    Muslim rule extended beyond the Arabian Peninsula
                    into the Levant, Egypt, Iraq and large parts of the
                    former Sasanian territories. This transformed the
                    political landscape of the region.
                `
            },
            {
                title: "Administrative organisation",
                text: `
                    The growing state required systems for public
                    finance, provincial government, military organisation
                    and communication. Administrative practices developed
                    to manage the needs of a much larger population.
                `
            },
            {
                title: "Development of major centres",
                text: `
                    Madinah remained a central religious and political
                    centre. Kufa later became an important centre of
                    administration, scholarship and political activity.
                `
            }
        ],

        scholars: [
            {
                name: "Abdullah ibn Abbas",
                field: "Qur'anic interpretation",
                contribution: `
                    Remembered in Islamic scholarship for his knowledge
                    of the Qur'an and explanations of its meanings.
                `
            },
            {
                name: "Zayd ibn Thabit",
                field: "Qur'anic compilation and writing",
                contribution: `
                    Played a major role in the collection of the Qur'anic
                    text during Abu Bakr's caliphate and in the work
                    associated with Uthman's standardised copies.
                `
            },
            {
                name: "Ali ibn Abi Talib",
                field: "Islamic knowledge and jurisprudence",
                contribution: `
                    Remembered for his knowledge, legal judgement,
                    eloquence and close relationship with Prophet
                    Muhammad ﷺ.
                `
            }
        ],

        discoveries: `
            The Rashidun period is best understood for its contributions
            to the preservation of religious knowledge, state organisation
            and the transmission of learning rather than for a catalogue
            of modern scientific discoveries.

            The collection and standardisation of the Qur'anic text was
            one of its most significant intellectual and religious
            achievements. The expansion of Muslim rule also brought
            different populations, languages, administrative traditions
            and bodies of knowledge into closer contact.
        `,

        architecture: `
            The architecture of this period was generally simpler than
            the monumental imperial architecture that developed in later
            centuries.

            The Prophet's Mosque in Madinah remained a central place
            of worship and community life. As Muslim settlements expanded,
            mosques became important centres for prayer, teaching and
            public gathering.

            The Great Mosque of Kufa became one of the important early
            mosque centres in Iraq. Later Islamic architecture developed
            many of its forms from these early religious and community
            spaces.
        `,

        timeline: [
            {
                date: "632 CE",
                title: "Abu Bakr becomes the first caliph",
                text: "The Muslim community enters the period of the Rashidun Caliphate."
            },
            {
                date: "632–634 CE",
                title: "The caliphate of Abu Bakr",
                text: "The leadership works to preserve the unity of the Muslim community."
            },
            {
                date: "634–644 CE",
                title: "The caliphate of Umar",
                text: "The Muslim state expands significantly and administrative institutions develop."
            },
            {
                date: "644–656 CE",
                title: "The caliphate of Uthman",
                text: "Standardised copies of the Qur'anic text are prepared and distributed."
            },
            {
                date: "656–661 CE",
                title: "The caliphate of Ali",
                text: "The Muslim community experiences major internal political conflict."
            },
            {
                date: "661 CE",
                title: "The end of Rashidun rule",
                text: "Umayyad rule begins under Mu'awiya ibn Abi Sufyan."
            }
        ],

        legacy: `
            The Rashidun era occupies a central place in Islamic history.
            It shaped the early political leadership of the Muslim community,
            strengthened the preservation of the Qur'an and established
            foundations for later Muslim administration.

            Its history is also studied for the challenges of leadership,
            consultation, unity and political disagreement in the early
            Muslim community. Historical accounts of this period should
            be approached carefully, recognising that different Muslim
            traditions interpret some events differently.
        `,

        references: [
            {
                title: "The Metropolitan Museum of Art — Arabian Peninsula, 500–1000 A.D.",
                url: "https://www.metmuseum.org/toah/ht/06/wap.html"
            },
            {
                title: "Cambridge University Press — The Abbasid Caliphate, chronology",
                url: "https://assets.cambridge.org/97811071/83247/frontmatter/9781107183247_frontmatter.pdf"
            },
            {
                title: "Islam Museum — The Rashidun Caliphate",
                url: "https://www.islam.museum/en/polity/rashidun-caliphate/"
            }
        ]
    },


    umayyad: {
        title: "The Umayyad Caliphate",
        period: "661–750 CE",
        subtitle: "The first great hereditary Islamic dynasty",
        location: "From the Arabian Peninsula across the Middle East, North Africa and into Iberia",
        capital: "Damascus",

        overview: `
            The Umayyad Caliphate was the first major hereditary dynasty
            in Islamic history. It was established in 661 CE under
            Mu'awiya ibn Abi Sufyan, following the end of the Rashidun
            period.

            With Damascus as its capital, the Umayyad state developed
            into an extensive empire stretching from parts of the
            Iberian Peninsula in the west to regions of Central Asia
            in the east.

            The Umayyad period was important for the development of
            Islamic government, Arabic administration, coinage,
            architecture and the visual expression of Islamic art.
        `,

        background: `
            Mu'awiya had served as governor of Syria before becoming
            caliph. His establishment of Umayyad rule shifted the main
            political centre of the Muslim state from Madinah to Damascus.

            The dynasty was strengthened under Abd al-Malik ibn Marwan,
            whose reign helped consolidate Umayyad authority after
            a period of political conflict.

            Arabic became increasingly important in government
            administration, while the state developed its own distinctive
            coinage and monumental architectural projects.

            The dynasty came to an end in 750 CE after the Abbasid
            revolution. An Umayyad branch later established a separate
            emirate in al-Andalus, centred on Cordoba.
        `,

        governance: `
            The Umayyads developed a more centralised dynastic system
            with Damascus as the principal seat of government.

            Provincial governors administered distant territories,
            while the central government supervised taxation,
            military organisation and political appointments.

            Under Abd al-Malik, Arabic was introduced more widely
            into administrative practice. The state also issued
            distinctively Islamic coinage, an important development
            in the formation of a recognisable imperial identity.
        `,

        achievements: [
            {
                title: "Arabic administrative reforms",
                text: `
                    Arabic became the principal language of government
                    administration across important parts of the empire.
                    This helped strengthen communication and the shared
                    administrative identity of the state.
                `
            },
            {
                title: "Islamic coinage",
                text: `
                    Abd al-Malik introduced important monetary reforms.
                    The new coinage used Islamic inscriptions and
                    distinctive designs, replacing earlier dependence
                    on Byzantine and Sasanian models.
                `
            },
            {
                title: "Territorial expansion",
                text: `
                    Umayyad rule expanded into North Africa and the
                    Iberian Peninsula in the west, and into Central
                    Asia and the regions around the Indus in the east.
                `
            },
            {
                title: "Monumental architecture",
                text: `
                    The dynasty sponsored major religious and secular
                    buildings, including the Dome of the Rock in
                    Jerusalem and the Great Mosque of Damascus.
                `
            }
        ],

        scholars: [
            {
                name: "Hasan al-Basri",
                field: "Theology and religious learning",
                contribution: `
                    An influential early Muslim scholar and preacher
                    associated with Basra. His teachings became important
                    in later Islamic discussions of ethics and spirituality.
                `
            },
            {
                name: "Ibn Shihab al-Zuhri",
                field: "Hadith and historical transmission",
                contribution: `
                    An important early transmitter of prophetic reports
                    and historical traditions. His work belongs to the
                    formative period of hadith scholarship.
                `
            },
            {
                name: "Raja ibn Haywa",
                field: "Religious learning and administration",
                contribution: `
                    A scholar and adviser associated with the Umayyad
                    court, remembered in historical accounts for his
                    religious knowledge and political influence.
                `
            }
        ],

        discoveries: `
            The Umayyad period is particularly significant for
            administrative and artistic developments.

            The reform of coinage under Abd al-Malik created a more
            recognisably Islamic monetary system. The increasing use
            of Arabic in government also contributed to the development
            of Arabic as a major language of administration and learning.

            The empire's geographical reach brought different artistic,
            technical and administrative traditions into contact.
        `,

        architecture: `
            Umayyad architecture represents an important early stage
            in the formation of Islamic architectural identity.

            The Dome of the Rock in Jerusalem, completed in 691 CE,
            is among the earliest surviving monumental Islamic buildings.
            Its mosaics and architectural design demonstrate the
            interaction of Islamic patronage with Byzantine and
            other regional artistic traditions.

            The Great Mosque of Damascus, commissioned under
            al-Walid I in the early eighth century, became another
            landmark of early Islamic architecture.

            Umayyad desert palaces, including Qasr Amra and Mshatta,
            also reveal the range of the dynasty's architectural
            patronage.
        `,

        timeline: [
            {
                date: "661 CE",
                title: "Establishment of Umayyad rule",
                text: "Mu'awiya ibn Abi Sufyan becomes caliph and Damascus becomes the political centre."
            },
            {
                date: "685–705 CE",
                title: "Reign of Abd al-Malik",
                text: "The state is consolidated and major administrative and monetary reforms are introduced."
            },
            {
                date: "691 CE",
                title: "Completion of the Dome of the Rock",
                text: "A major monument of early Islamic architecture is completed in Jerusalem."
            },
            {
                date: "705–715 CE",
                title: "Reign of al-Walid I",
                text: "Major mosque-building projects are undertaken, including the Great Mosque of Damascus."
            },
            {
                date: "711 CE",
                title: "Muslim forces enter Iberia",
                text: "The expansion into the Iberian Peninsula begins."
            },
            {
                date: "750 CE",
                title: "End of the Umayyad Caliphate in Damascus",
                text: "The Abbasid revolution brings the dynasty's rule in the central caliphate to an end."
            }
        ],

        legacy: `
            The Umayyad dynasty helped shape the political geography
            and artistic identity of the early Islamic world.

            Its administrative reforms strengthened the role of Arabic,
            while its architecture established important models for
            later mosques and monumental buildings.

            The Umayyad legacy also continued in al-Andalus, where
            an Umayyad branch later established a powerful centre
            of government and culture in Cordoba.
        `,

        references: [
            {
                title: "The Metropolitan Museum of Art — The Eastern Mediterranean, 500–1000 A.D.",
                url: "https://www.metmuseum.org/de/toah/ht/06/wae"
            },
            {
                title: "Cambridge University Press — The Abbasid Caliphate, chronology",
                url: "https://assets.cambridge.org/97811071/83247/frontmatter/9781107183247_frontmatter.pdf"
            }
        ]
    },


    abbasid: {
        title: "The Abbasid Caliphate",
        period: "750–1258 CE",
        subtitle: "A major age of scholarship, culture and intellectual exchange",
        location: "The Middle East, North Africa and parts of Central Asia",
        capital: "Baghdad",

        overview: `
            The Abbasid Caliphate came to power in 750 CE after the
            overthrow of the Umayyad dynasty in the central Islamic
            lands.

            The Abbasids established Baghdad as their capital in 762 CE.
            The city developed into one of the world's most important
            centres of trade, government, scholarship and culture.

            The Abbasid period is especially associated with the
            development of mathematics, medicine, astronomy, philosophy,
            literature, geography and translation. Scholars worked
            across a wide intellectual landscape, drawing on Arabic,
            Persian, Greek, Syriac and Indian traditions.

            Abbasid political authority changed over the centuries.
            Although the caliphate continued until the Mongol capture
            of Baghdad in 1258 CE, its rulers did not exercise the same
            level of direct political power throughout the entire period.
        `,

        background: `
            The Abbasid movement gained support from several groups
            dissatisfied with Umayyad rule. In 750 CE, Abbasid forces
            defeated the last Umayyad caliph in the central Islamic
            territories and established a new dynasty.

            The Abbasids traced their family lineage to al-Abbas,
            an uncle of Prophet Muhammad ﷺ.

            Caliph al-Mansur founded Baghdad in 762 CE. Its location
            near major trade routes helped it become a centre of
            commerce and intellectual exchange.

            Under caliphs such as Harun al-Rashid and al-Ma'mun,
            the Abbasid court became associated with scholarship,
            translation and cultural patronage.
        `,

        governance: `
            The Abbasid administration developed a sophisticated
            bureaucracy influenced by earlier Persian administrative
            traditions as well as Islamic political institutions.

            The vizier became an important figure in government.
            Officials supervised taxation, correspondence, provincial
            administration and the management of the central state.

            The caliph remained the symbolic head of the political
            order, but over time regional dynasties and military
            commanders gained greater independence.

            In 945 CE, the Buyids entered Baghdad and exercised
            substantial political power while the Abbasid caliphs
            continued in a reduced role. The Mongol capture of
            Baghdad in 1258 ended the Baghdad-based caliphate.
        `,

        achievements: [
            {
                title: "The translation movement",
                text: `
                    Scholars translated and studied works from Greek,
                    Persian, Syriac and other intellectual traditions.
                    These activities helped preserve, discuss and
                    develop knowledge in philosophy, medicine,
                    mathematics and astronomy.
                `
            },
            {
                title: "Growth of mathematics",
                text: `
                    Mathematical scholarship developed significantly.
                    Al-Khwarizmi's work on algebra became especially
                    influential, and the Arabic transmission of
                    mathematical knowledge helped shape later
                    developments in other regions.
                `
            },
            {
                title: "Medical scholarship",
                text: `
                    Physicians and scholars wrote medical works,
                    developed clinical discussions and organised
                    knowledge drawn from earlier traditions and
                    their own observations.
                `
            },
            {
                title: "Libraries and learning",
                text: `
                    Baghdad became associated with scholarly libraries,
                    book production, translation and intellectual
                    exchange. The House of Wisdom is particularly
                    associated with the Abbasid court and the
                    scholarly culture of the city.
                `
            },
            {
                title: "Trade and urban development",
                text: `
                    Baghdad's location helped connect commercial
                    networks across Asia, Africa and the Mediterranean.
                    Trade supported urban growth and brought people,
                    materials and ideas into contact.
                `
            }
        ],

        scholars: [
            {
                name: "Al-Khwarizmi",
                field: "Mathematics and astronomy",
                contribution: `
                    His mathematical writings helped establish
                    algebra as a systematic discipline. The word
                    algorithm is derived from the Latinised form
                    of his name.
                `
            },
            {
                name: "Hunayn ibn Ishaq",
                field: "Medicine and translation",
                contribution: `
                    A leading translator and physician who helped
                    transmit Greek medical and philosophical works
                    into Arabic and Syriac.
                `
            },
            {
                name: "Al-Kindi",
                field: "Philosophy and sciences",
                contribution: `
                    An influential philosopher who worked across
                    mathematics, medicine, music theory and other
                    fields of learning.
                `
            },
            {
                name: "Al-Razi",
                field: "Medicine",
                contribution: `
                    A major physician and writer whose medical
                    works discussed clinical observation,
                    diagnosis and treatment.
                `
            }
        ],

        discoveries: `
            Abbasid-era scholarship contributed to the development
            of algebra, astronomy, medicine, optics, geography and
            philosophical inquiry.

            Al-Khwarizmi's mathematical writings helped shape the
            development of algebra. Medical writers such as al-Razi
            expanded clinical literature. Scholars also studied
            optics and the natural sciences, building on earlier
            Greek, Persian and Indian works while developing
            their own approaches.

            The period should not be treated as the work of one city
            or one group alone. Intellectual activity took place
            across a wide network of centres and cultures.
        `,

        architecture: `
            Abbasid architecture developed distinctive forms in
            Iraq and other parts of the Islamic world.

            Baghdad was founded as a planned round city by
            al-Mansur, although much of its original structure
            has not survived.

            Samarra, which served as an Abbasid capital during
            the ninth century, became known for its monumental
            urban planning and the Great Mosque with its famous
            spiral minaret.

            Abbasid architectural decoration included brickwork,
            carved stucco and evolving geometric and vegetal
            ornament.
        `,

        timeline: [
            {
                date: "750 CE",
                title: "Abbasid revolution",
                text: "The Abbasids overthrow the Umayyad caliphate in the central Islamic lands."
            },
            {
                date: "762 CE",
                title: "Foundation of Baghdad",
                text: "Caliph al-Mansur establishes a new capital on the Tigris."
            },
            {
                date: "786–809 CE",
                title: "Reign of Harun al-Rashid",
                text: "The Abbasid court becomes associated with wealth, administration and cultural patronage."
            },
            {
                date: "813–833 CE",
                title: "Reign of al-Ma'mun",
                text: "Scholarly activity and translation receive important court support."
            },
            {
                date: "836 CE",
                title: "The Abbasid court moves to Samarra",
                text: "Samarra becomes the imperial capital for a period."
            },
            {
                date: "945 CE",
                title: "Buyid control of Baghdad",
                text: "The Abbasid caliphs retain their title while political power shifts to the Buyids."
            },
            {
                date: "1258 CE",
                title: "Mongol capture of Baghdad",
                text: "The Baghdad-based Abbasid caliphate comes to an end."
            }
        ],

        legacy: `
            The Abbasid era left a lasting influence on world history
            through its scholarship, literature, medicine, mathematics,
            philosophy, architecture and commercial networks.

            The translation and study of earlier works helped preserve
            important bodies of knowledge, while Muslim scholars
            also developed new ideas and methods.

            Abbasid intellectual traditions influenced later centres
            of learning across the Muslim world and contributed
            to the transmission of knowledge into other regions.
        `,

        references: [
            {
                title: "Islam Museum — Abbasid Caliphate",
                url: "https://islam.museum/en/time-browser/polity/abbasid-caliphate/"
            },
            {
                title: "Islam Museum — Abbasid Baghdad and the Silk Roads",
                url: "https://www.islam.museum/en/exhibits/pathway-g11-chw3m-baghdad-and-the-silk-roads/"
            },
            {
                title: "UNESCO — Ibn al-Haytham's Scientific Method",
                url: "https://www.unesco.org/en/articles/ibn-al-haythams-scientific-method"
            },
            {
                title: "UNESCO — History of Civilizations of Central Asia",
                url: "https://unesdoc.unesco.org/in/rest/annotationSVC/DownloadWatermarkedAttachment/attach_import_ee5bd446-a11d-4a1a-b6ac-64b945c80037?_=111664engo.pdf"
            }
        ]
    },


    goldenAge: {
        title: "The Islamic Golden Age",
        period: "Approximately 8th–14th centuries",
        subtitle: "An era of scientific, medical and intellectual achievement",
        location: "Baghdad, Cairo, Cordoba, Bukhara, Samarkand and other centres",
        capital: "No single capital",

        overview: `
            The term Islamic Golden Age describes a broad period
            of flourishing intellectual, scientific, medical,
            artistic and cultural activity across many Muslim-ruled
            societies.

            It was not a single empire or a period with one capital.
            Scholarship developed in numerous cities, including
            Baghdad, Cairo, Cordoba, Bukhara and Samarkand.

            Scholars worked in mathematics, astronomy, medicine,
            optics, geography, engineering, philosophy and literature.
            Their work drew upon earlier traditions while also
            producing original research, experiments, observations
            and new systems of knowledge.

            The dates used for the Golden Age vary among historians.
            This page uses approximately the eighth to fourteenth
            centuries as a broad educational guide rather than
            a fixed historical boundary.
        `,

        background: `
            The growth of scholarship in the medieval Islamic world
            was supported by urban centres, trade networks, libraries,
            courts, hospitals, educational institutions and the
            movement of scholars across regions.

            Translation movements made works from Greek, Persian,
            Syriac and Indian traditions available to Arabic-reading
            scholars. These texts were studied, criticised, expanded
            and incorporated into new works.

            Scientific and intellectual activity was not limited
            to the Abbasid court. It continued under many later
            dynasties and in regions stretching from al-Andalus
            to Central Asia.
        `,

        governance: `
            There was no single government responsible for the
            entire Islamic Golden Age.

            Different caliphates, dynasties and regional rulers
            supported scholarship in different ways. Some sponsored
            libraries, observatories, hospitals and scholars at court.
            Other intellectual communities developed through
            teaching circles, religious institutions, private study
            and professional networks.

            Political competition between states sometimes encouraged
            rulers to attract respected scholars and commission
            important works.
        `,

        achievements: [
            {
                title: "Mathematics and algebra",
                text: `
                    Scholars developed algebraic methods, advanced
                    arithmetic and contributed to the transmission
                    and development of numerical systems.
                    Al-Khwarizmi's work became particularly influential.
                `
            },
            {
                title: "Medicine and hospitals",
                text: `
                    Medical scholars wrote influential encyclopaedias,
                    studied diseases and developed medical teaching.
                    Hospitals in major cities served as places for
                    treatment and medical practice.
                `
            },
            {
                title: "Optics and experimentation",
                text: `
                    Ibn al-Haytham made important contributions
                    to the study of light and vision. His writings
                    emphasised observation, experimentation and
                    the testing of explanations.
                `
            },
            {
                title: "Astronomy",
                text: `
                    Astronomers improved observational techniques,
                    developed astronomical tables and constructed
                    instruments used to study the movement of
                    celestial bodies.
                `
            },
            {
                title: "Geography and travel",
                text: `
                    Geographers and travellers recorded information
                    about regions, trade routes, cities, peoples
                    and the physical world.
                `
            }
        ],

        scholars: [
            {
                name: "Ibn al-Haytham",
                field: "Optics and mathematics",
                contribution: `
                    His Book of Optics examined light, vision and
                    visual perception. He used mathematical reasoning
                    and experimental investigation in his work.
                `
            },
            {
                name: "Ibn Sina",
                field: "Medicine and philosophy",
                contribution: `
                    His Canon of Medicine became one of the most
                    influential medical works of the medieval period
                    and was studied in several regions for centuries.
                `
            },
            {
                name: "Al-Biruni",
                field: "Astronomy, mathematics and geography",
                contribution: `
                    He wrote on astronomy, mathematics, geography,
                    chronology and the study of different cultures.
                `
            },
            {
                name: "Al-Khwarizmi",
                field: "Algebra and mathematics",
                contribution: `
                    His writings helped systematise algebraic
                    methods and influenced mathematical learning
                    beyond the Islamic world.
                `
            },
            {
                name: "Al-Zahrawi",
                field: "Medicine and surgery",
                contribution: `
                    His medical encyclopaedia included detailed
                    discussions of surgical procedures and instruments.
                `
            },
            {
                name: "Ibn Rushd",
                field: "Philosophy, law and medicine",
                contribution: `
                    He wrote influential commentaries on Aristotle
                    and works on philosophy, Islamic law and medicine.
                `
            }
        ],

        discoveries: `
            The intellectual achievements of the period were broad
            and developed across many generations.

            In mathematics, algebraic methods were systematised and
            advanced. In optics, Ibn al-Haytham investigated light
            and vision through mathematical and experimental approaches.
            In medicine, scholars produced major medical encyclopaedias
            and works on diagnosis and treatment.

            Astronomers improved observational methods and instruments,
            while geographers expanded written knowledge of the world.

            These achievements were produced by scholars working
            in different languages, regions and political settings.
        `,

        architecture: `
            The Golden Age was accompanied by the development
            of important urban and architectural centres.

            Baghdad, Cairo, Cordoba, Samarkand and other cities
            contained mosques, libraries, hospitals, madrasas,
            observatories, markets and public facilities.

            Architectural traditions varied by region. They included
            monumental mosques, courtyards, domes, arches, carved
            stucco, geometric decoration, gardens and complex
            water-management systems.
        `,

        timeline: [
            {
                date: "8th century",
                title: "Expansion of scholarly activity",
                text: "Major centres of learning develop under several Muslim-ruled states."
            },
            {
                date: "8th–9th centuries",
                title: "Translation movement",
                text: "Scholars translate and study works from Greek, Persian, Syriac and Indian traditions."
            },
            {
                date: "9th century",
                title: "Mathematical development",
                text: "Al-Khwarizmi's influential mathematical works help shape algebra."
            },
            {
                date: "10th–11th centuries",
                title: "Major scientific scholarship",
                text: "Ibn Sina, al-Biruni and Ibn al-Haytham produce influential works."
            },
            {
                date: "11th–12th centuries",
                title: "Medical and philosophical influence",
                text: "Scholarly works circulate widely and are translated into other languages."
            },
            {
                date: "12th–14th centuries",
                title: "Continuing regional scholarship",
                text: "Scientific, medical and intellectual activity continues in multiple centres."
            }
        ],

        legacy: `
            The Islamic Golden Age contributed significantly to
            the history of mathematics, medicine, astronomy, optics,
            geography and philosophy.

            Its legacy includes the preservation and development
            of earlier knowledge, original scholarship and the
            transmission of ideas across cultural and linguistic
            boundaries.

            The period is best understood as a broad network of
            intellectual activity rather than the achievement of
            one empire, one city or one civilisation acting alone.
        `,

        references: [
            {
                title: "UNESCO — Ibn al-Haytham's Scientific Method",
                url: "https://www.unesco.org/en/articles/ibn-al-haythams-scientific-method"
            },
            {
                title: "UNESCO Courier — Avicenna",
                url: "https://courier.unesco.org/en/articles/avicenna"
            },
            {
                title: "UNESCO — History of Civilizations of Central Asia",
                url: "https://unesdoc.unesco.org/in/rest/annotationSVC/DownloadWatermarkedAttachment/attach_import_ee5bd446-a11d-4a1a-b6ac-64b945c80037?_=111664engo.pdf"
            },
            {
                title: "UNESCO — Science and Technology along the Silk Roads",
                url: "https://en.unesco.org/silkroad/sites/default/files/knowledge-bank-article/vol_V%20silk%20road_science%20and%20technology.pdf"
            }
        ]
    },


    ottoman: {
        title: "The Ottoman Empire",
        period: "c. 1299–1922 CE",
        subtitle: "A powerful empire connecting Europe, Asia and Africa",
        location: "Anatolia, the Balkans, the Middle East and North Africa",
        capital: "Bursa, Edirne and later Constantinople (Istanbul)",

        overview: `
            The Ottoman Empire was one of the longest-lasting
            and most influential Muslim-ruled empires in history.

            It emerged in north-western Anatolia around the end
            of the thirteenth century under Osman I. Over the
            following centuries, it expanded across Anatolia,
            south-eastern Europe, the Middle East and North Africa.

            The conquest of Constantinople in 1453 by Sultan
            Mehmed II transformed the city into the Ottoman capital.
            Under later rulers, especially Suleiman I, the empire
            became a major political, military, commercial and
            cultural power.

            The Ottoman sultanate was abolished in 1922.
        `,

        background: `
            The Ottoman state began as a small frontier principality
            in north-western Anatolia. Its early rulers expanded
            their territory through military campaigns, diplomacy
            and the development of political institutions.

            Osman I gave his name to the dynasty. His successors
            expanded into the Balkans and strengthened the state's
            administrative and military structures.

            In 1453, Mehmed II conquered Constantinople, which
            became the imperial capital. The city was later known
            as Istanbul and became a major centre of Ottoman
            government, commerce, architecture and learning.

            During the sixteenth century, the empire reached
            a period of exceptional power under rulers such
            as Selim I and Suleiman I.
        `,

        governance: `
            The Ottoman Empire was ruled by a sultan and supported
            by an extensive administrative system.

            The imperial government included senior officials,
            provincial governors, military institutions and
            judicial authorities. The grand vizier became one
            of the most important officials in the empire.

            The empire governed a diverse population with
            different languages, religions and local traditions.
            Its institutions changed over time, particularly
            during the reform movements of the nineteenth century.

            The Tanzimat reforms sought to reorganise parts of
            the administration, law, military and education systems.
        `,

        achievements: [
            {
                title: "Conquest of Constantinople",
                text: `
                    Mehmed II captured Constantinople in 1453.
                    The city became the Ottoman capital and
                    developed into a major centre of imperial
                    government, trade and culture.
                `
            },
            {
                title: "Imperial architecture",
                text: `
                    Ottoman architects developed monumental
                    mosque complexes, domes, courtyards, schools,
                    hospitals, public kitchens and other civic
                    structures.
                `
            },
            {
                title: "Legal and administrative development",
                text: `
                    Ottoman rulers developed administrative and
                    legal institutions to govern a large and
                    diverse empire. These institutions evolved
                    over several centuries.
                `
            },
            {
                title: "Arts and craftsmanship",
                text: `
                    Ottoman artistic production included calligraphy,
                    manuscript illumination, ceramics, textiles,
                    metalwork and architectural decoration.
                `
            },
            {
                title: "Trade and infrastructure",
                text: `
                    The empire connected commercial routes across
                    Europe, Asia and Africa. Roads, bridges, caravanserais
                    and other public works supported travel and trade.
                `
            }
        ],

        scholars: [
            {
                name: "Taqi al-Din",
                field: "Astronomy and engineering",
                contribution: `
                    An Ottoman-era astronomer and engineer who
                    established an observatory in Istanbul during
                    the sixteenth century and wrote on several
                    scientific subjects.
                `
            },
            {
                name: "Katip Çelebi",
                field: "Geography and bibliography",
                contribution: `
                    A seventeenth-century Ottoman scholar known
                    for works on geography, history and the
                    organisation of written knowledge.
                `
            },
            {
                name: "Mimar Sinan",
                field: "Architecture and engineering",
                contribution: `
                    The celebrated Ottoman chief architect whose
                    buildings shaped the architectural identity
                    of the empire, including major mosque complexes.
                `
            }
        ],

        discoveries: `
            Ottoman contributions included developments in
            architecture, engineering, cartography, medicine,
            astronomy, military technology and public infrastructure.

            Ottoman scholars and craftspeople worked within
            established traditions while adapting techniques
            and materials to the needs of the empire.

            The empire's observatories, libraries, schools,
            workshops and administrative institutions formed
            part of its wider intellectual and technical life.
        `,

        architecture: `
            Ottoman architecture is recognised for its large
            central domes, elegant minarets, spacious prayer halls
            and carefully organised mosque complexes.

            Mimar Sinan was one of the most influential architects
            of the imperial period. His major works include the
            Süleymaniye Mosque in Istanbul and the Selimiye Mosque
            in Edirne.

            Ottoman building projects often combined places
            of worship with schools, hospitals, public kitchens,
            baths and other facilities serving urban communities.

            The Topkapi Palace also became an important centre
            of imperial government and court life.
        `,

        timeline: [
            {
                date: "c. 1299 CE",
                title: "Emergence of the Ottoman state",
                text: "Osman I establishes the principality that develops into the Ottoman dynasty."
            },
            {
                date: "1453 CE",
                title: "Conquest of Constantinople",
                text: "Mehmed II captures the city and makes it the imperial capital."
            },
            {
                date: "1516–1517 CE",
                title: "Ottoman expansion into Syria and Egypt",
                text: "Selim I's campaigns bring these territories under Ottoman rule."
            },
            {
                date: "1520–1566 CE",
                title: "Reign of Suleiman I",
                text: "The empire reaches a period of major political, military and architectural influence."
            },
            {
                date: "16th century",
                title: "The age of Mimar Sinan",
                text: "Major imperial mosque complexes and public buildings are constructed."
            },
            {
                date: "1839 CE",
                title: "Beginning of the Tanzimat period",
                text: "A series of reforms seeks to reorganise the empire's institutions."
            },
            {
                date: "1922 CE",
                title: "Abolition of the sultanate",
                text: "The Ottoman sultanate formally comes to an end."
            }
        ],

        legacy: `
            The Ottoman Empire left a major architectural,
            administrative, artistic and cultural legacy.

            Its mosques, bridges, palaces, schools and public
            buildings remain important parts of the heritage
            of many countries.

            Ottoman history also shaped the modern political
            and cultural landscape of south-eastern Europe,
            Anatolia, the Middle East and North Africa.
        `,

        references: [
            {
                title: "HISTORY — Ottoman Empire",
                url: "https://www.history.com/articles/ottoman-empire"
            },
            {
                title: "The Metropolitan Museum of Art — Eastern Mediterranean, 1400–1600 A.D.",
                url: "https://artistproject.metmuseum.org/toah/ht/08/wae.html"
            },
            {
                title: "The Metropolitan Museum of Art — Arabian Peninsula, 1000–1400 A.D.",
                url: "https://www.metmuseum.org/ko/toah/ht/07/wap.html"
            }
        ]
    }

};


/* =========================================================
   IQRANIX — ISLAMIC CIVILISATIONS
   PART 2: CORRECTED PAGE FUNCTIONS AND INTERACTIONS
========================================================= */


/* =========================================================
   1. HELPER FUNCTIONS
========================================================= */

function civilisationEscape(value = "") {
    return String(value)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}


function civilisationArray(value) {
    if (Array.isArray(value)) return value;
    if (value === undefined || value === null) return [];
    return [value];
}


/* Supports both goldenAge and golden-age */
function getCivilisationData(id) {

    if (!id || !CIVILISATIONS_DATA) return null;

    if (CIVILISATIONS_DATA[id]) {
        return CIVILISATIONS_DATA[id];
    }

    const convertedId = id.replace(
        /-([a-z])/g,
        (_, letter) => letter.toUpperCase()
    );

    return CIVILISATIONS_DATA[convertedId] || null;
}


/* =========================================================
   2. HISTORICAL REFERENCES
========================================================= */

function civilisationReferenceHTML(references) {

    const items = civilisationArray(references);

    if (!items.length) {
        return `
            <p class="reference-empty">
                References for this topic are being prepared.
            </p>
        `;
    }

    return items.map((reference, index) => {

        const title = typeof reference === "string"
            ? reference
            : reference.title || "Historical reference";

        const url = typeof reference === "object"
            ? reference.url
            : "";

        if (url && /^https?:\/\//i.test(url)) {
            return `
                <a class="civilisation-reference"
                   href="${civilisationEscape(url)}"
                   target="_blank"
                   rel="noopener noreferrer">

                    <span class="reference-number">
                        ${index + 1}
                    </span>

                    <span>${civilisationEscape(title)}</span>

                    <i class="fa-solid fa-arrow-up-right-from-square"></i>
                </a>
            `;
        }

        return `
            <div class="civilisation-reference">
                <span class="reference-number">${index + 1}</span>
                <span>${civilisationEscape(title)}</span>
            </div>
        `;

    }).join("");
}


/* =========================================================
   3. DETAIL WINDOW STYLES
========================================================= */

function addCivilisationDetailStyles() {

    if (document.getElementById("civilisationDetailStyles")) {
        return;
    }

    const style = document.createElement("style");

    style.id = "civilisationDetailStyles";

    style.textContent = `

    #civilisationDetailOverlay {
        position: fixed;
        inset: 0;
        z-index: 99999;
        display: none;
        overflow-y: auto;
        background: rgba(2, 8, 25, 0.96);
        backdrop-filter: blur(12px);
        padding: 20px 14px 40px;
    }

    #civilisationDetailOverlay.active {
        display: block;
    }

    .civilisation-detail-container {
        position: relative;
        width: 100%;
        max-width: 900px;
        margin: 15px auto;
        padding: 28px 22px;
        color: #f8edce;
        background:
            radial-gradient(
                circle at top right,
                rgba(35, 75, 139, .42),
                transparent 40%
            ),
            linear-gradient(145deg, #0b2144, #06132c 75%);
        border: 1px solid #c6a45b;
        border-radius: 18px;
        box-shadow: 0 15px 55px rgba(0,0,0,.5);
    }

    .civilisation-detail-close {
        position: sticky;
        top: 8px;
        float: right;
        z-index: 5;
        width: 42px;
        height: 42px;
        border: 1px solid #c9a75d;
        border-radius: 50%;
        color: #f5d58c;
        background: #0b1d3c;
        font-size: 20px;
        cursor: pointer;
    }

    .civilisation-detail-eyebrow {
        color: #d9b96f;
        font-size: 11px;
        letter-spacing: 3px;
        text-transform: uppercase;
        margin-bottom: 12px;
    }

    .civilisation-detail-title {
        clear: both;
        color: #f3d58e;
        font-family: 'Cormorant Garamond', Georgia, serif;
        font-size: clamp(30px, 7vw, 48px);
        line-height: 1.12;
        margin: 12px 0;
    }

    .civilisation-detail-dates {
        display: inline-block;
        color: #f1d28a;
        border: 1px solid rgba(211,176,103,.65);
        border-radius: 30px;
        padding: 7px 15px;
        font-size: 13px;
        margin: 8px 0 18px;
    }

    .civilisation-detail-subtitle {
        color: #e9dfc9;
        font-family: 'Cormorant Garamond', Georgia, serif;
        font-size: 21px;
        font-style: italic;
        line-height: 1.5;
        margin-bottom: 22px;
    }

    .civilisation-detail-section {
        margin-top: 27px;
        padding-top: 19px;
        border-top: 1px solid rgba(206,174,105,.35);
    }

    .civilisation-detail-section h3 {
        color: #e8c477;
        font-family: 'Cormorant Garamond', Georgia, serif;
        font-size: 25px;
        margin: 0 0 12px;
    }

    .civilisation-detail-section p {
        color: #e5e9f2;
        font-size: 14px;
        line-height: 1.9;
        margin: 0;
        white-space: pre-line;
    }

    .civilisation-records {
        display: grid;
        gap: 12px;
    }

    .civilisation-record {
        padding: 15px;
        border: 1px solid rgba(206,174,105,.3);
        border-radius: 10px;
        background: rgba(255,255,255,.035);
    }

    .civilisation-record h4 {
        color: #e8c477;
        font-family: 'Cormorant Garamond', Georgia, serif;
        font-size: 21px;
        margin: 0 0 8px;
    }

    .civilisation-record span {
        display: block;
        color: #d9b96f;
        font-size: 12px;
        margin-bottom: 8px;
    }

    .civilisation-record p {
        color: #e5e9f2;
        font-size: 14px;
        line-height: 1.8;
        white-space: pre-line;
    }

    .civilisation-fact-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        margin-top: 20px;
    }

    .civilisation-fact {
        padding: 14px;
        border: 1px solid rgba(204,169,96,.4);
        border-radius: 10px;
        background: rgba(255,255,255,.035);
    }

    .civilisation-fact span {
        display: block;
        color: #c7a967;
        font-size: 10px;
        letter-spacing: 1.5px;
        text-transform: uppercase;
        margin-bottom: 7px;
    }

    .civilisation-fact strong {
        color: #fff0c9;
        font-size: 13px;
        line-height: 1.5;
        font-weight: 500;
    }

    .civilisation-reference {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 13px 10px;
        margin: 8px 0;
        border: 1px solid rgba(205,173,105,.3);
        border-radius: 9px;
        color: #e9dfc9;
        background: rgba(255,255,255,.035);
        text-decoration: none;
        font-size: 13px;
        line-height: 1.5;
    }

    a.civilisation-reference:hover {
        border-color: #d9b96f;
        background: rgba(211,177,104,.1);
    }

    .reference-number {
        display: grid;
        place-items: center;
        flex-shrink: 0;
        width: 27px;
        height: 27px;
        border-radius: 50%;
        color: #07162f;
        background: #d9b96f;
        font-weight: 700;
    }

    .civilisation-reference i {
        margin-left: auto;
        color: #d9b96f;
    }

    .reference-empty {
        color: #c9d0dc;
        font-size: 13px;
    }

    .civilisation-detail-footer {
        text-align: center;
        color: #d7b76e;
        font-family: 'Cormorant Garamond', Georgia, serif;
        font-size: 17px;
        margin-top: 30px;
        padding-top: 20px;
        border-top: 1px solid rgba(206,174,105,.35);
    }

    @media(max-width: 480px) {

        #civilisationDetailOverlay {
            padding: 8px;
        }

        .civilisation-detail-container {
            padding: 22px 15px;
            margin: 5px auto;
        }

        .civilisation-fact-grid {
            grid-template-columns: 1fr;
        }
    }

    `;

    document.head.appendChild(style);
}


/* =========================================================
   4. CREATE THE DETAIL WINDOW
========================================================= */

function createCivilisationDetailWindow() {

    if (document.getElementById("civilisationDetailOverlay")) {
        return;
    }

    const overlay = document.createElement("div");

    overlay.id = "civilisationDetailOverlay";

    overlay.innerHTML = `
        <article class="civilisation-detail-container">

            <button
                class="civilisation-detail-close"
                id="closeCivilisationDetail"
                aria-label="Close details">

                <i class="fa-solid fa-xmark"></i>

            </button>

            <div id="civilisationDetailContent"></div>

        </article>
    `;

    document.body.appendChild(overlay);

    overlay.addEventListener("click", function(event) {

        if (event.target === overlay) {
            closeCivilisationDetails();
        }

    });

    document.getElementById("closeCivilisationDetail")
        .addEventListener("click", closeCivilisationDetails);
}


/* =========================================================
   5. RENDER TEXT SECTIONS
========================================================= */

function civilisationSection(title, content) {

    if (!content) return "";

    return `
        <section class="civilisation-detail-section">

            <h3>${civilisationEscape(title)}</h3>

            <p>${civilisationEscape(content)}</p>

        </section>
    `;
}


/* =========================================================
   6. RENDER OBJECT ARRAYS

   Supports achievements, scholars and timeline.
========================================================= */

function civilisationRecordsHTML(records, type = "achievement") {

    const items = civilisationArray(records);

    if (!items.length) return "";

    return `
        <div class="civilisation-records">

            ${items.map(item => {

                if (typeof item !== "object" || item === null) {
                    return `
                        <article class="civilisation-record">
                            <p>${civilisationEscape(item)}</p>
                        </article>
                    `;
                }

                let heading = "";
                let label = "";
                let description = "";

                if (type === "scholar") {
                    heading = item.name || "Scholar";
                    label = item.field || "";
                    description = item.contribution || item.text || "";
                }

                else if (type === "timeline") {
                    heading = item.title || "Historical event";
                    label = item.date || "";
                    description = item.text || "";
                }

                else {
                    heading = item.title || "Achievement";
                    label = item.field || "";
                    description = item.text || item.contribution || "";
                }

                return `
                    <article class="civilisation-record">

                        <h4>${civilisationEscape(heading)}</h4>

                        ${label ? `
                            <span>${civilisationEscape(label)}</span>
                        ` : ""}

                        ${description ? `
                            <p>${civilisationEscape(description)}</p>
                        ` : ""}

                    </article>
                `;

            }).join("")}

        </div>
    `;
}


/* =========================================================
   7. OPEN CIVILISATION DETAILS
========================================================= */

function openCivilisationDetails(civilisationId) {

    const civilisation = getCivilisationData(civilisationId);

    if (!civilisation) {
        console.error("Civilisation not found:", civilisationId);
        return;
    }

    addCivilisationDetailStyles();
    createCivilisationDetailWindow();

    const content = document.getElementById(
        "civilisationDetailContent"
    );

    if (!content) return;

    content.innerHTML = `

        <div class="civilisation-detail-eyebrow">
            IQRANIX • ISLAMIC CIVILISATIONS
        </div>

        <h1 class="civilisation-detail-title">
            ${civilisationEscape(civilisation.title)}
        </h1>

        <div class="civilisation-detail-dates">
            <i class="fa-regular fa-calendar"></i>
            ${civilisationEscape(civilisation.period || "Historical period")}
        </div>

        <p class="civilisation-detail-subtitle">
            ${civilisationEscape(civilisation.subtitle || "")}
        </p>


        <div class="civilisation-fact-grid">

            <div class="civilisation-fact">
                <span>Historical region</span>
                <strong>
                    ${civilisationEscape(civilisation.location || "Not specified")}
                </strong>
            </div>

            <div class="civilisation-fact">
                <span>Capital / major centre</span>
                <strong>
                    ${civilisationEscape(civilisation.capital || "Varied by period")}
                </strong>
            </div>

        </div>


        ${civilisationSection(
            "Historical Overview",
            civilisation.overview
        )}

        ${civilisationSection(
            "Historical Background",
            civilisation.background
        )}

        ${civilisationSection(
            "Governance and Administration",
            civilisation.governance
        )}


        ${civilisation.achievements ? `
            <section class="civilisation-detail-section">

                <h3>Major Achievements</h3>

                ${civilisationRecordsHTML(
                    civilisation.achievements,
                    "achievement"
                )}

            </section>
        ` : ""}


        ${civilisation.scholars ? `
            <section class="civilisation-detail-section">

                <h3>Scholars and Knowledge</h3>

                ${civilisationRecordsHTML(
                    civilisation.scholars,
                    "scholar"
                )}

            </section>
        ` : ""}


        ${civilisationSection(
            "Discoveries and Contributions",
            civilisation.discoveries
        )}

        ${civilisationSection(
            "Architecture and Monuments",
            civilisation.architecture
        )}


        ${civilisation.timeline ? `
            <section class="civilisation-detail-section">

                <h3>Historical Timeline</h3>

                ${civilisationRecordsHTML(
                    civilisation.timeline,
                    "timeline"
                )}

            </section>
        ` : ""}


        ${civilisationSection(
            "Historical Legacy",
            civilisation.legacy
        )}


        <section class="civilisation-detail-section">

            <h3>
                <i class="fa-solid fa-book-open"></i>
                Historical References
            </h3>

            ${civilisationReferenceHTML(civilisation.references)}

        </section>


        <div class="civilisation-detail-footer">
            ✧ Knowledge • Heritage • Inspiration ✧
            <br>
            <small>POWERED BY IQRANIX</small>
        </div>

    `;

    const overlay = document.getElementById(
        "civilisationDetailOverlay"
    );

    overlay.classList.add("active");

    document.body.style.overflow = "hidden";

    overlay.scrollTop = 0;
}


function closeCivilisationDetails() {

    const overlay = document.getElementById(
        "civilisationDetailOverlay"
    );

    if (overlay) {
        overlay.classList.remove("active");
    }

    document.body.style.overflow = "";
}


/* =========================================================
   8. MAKE ENTIRE CIVILISATION CARDS CLICKABLE
========================================================= */

function setupLearnMoreButtons() {

    document.querySelectorAll(".civilisation-card").forEach(card => {

        if (card.dataset.clickReady === "true") return;

        card.dataset.clickReady = "true";
        card.style.cursor = "pointer";

        card.addEventListener("click", function(event) {

            event.preventDefault();

            const button = event.target.closest(".learn-more-btn");

            const civilisationId =
                (button && button.dataset.civilisation) ||
                card.dataset.civilisation;

            if (civilisationId) {
                openCivilisationDetails(civilisationId);
            } else {
                console.warn(
                    "This civilisation card needs a data-civilisation attribute."
                );
            }

        });

    });

}


/* =========================================================
   9. CIVILISATION SEARCH
========================================================= */

function setupCivilisationSearch() {

    const openButton = document.getElementById(
        "openCivilisationSearch"
    );

    const searchPanel = document.getElementById(
        "civilisationSearchPanel"
    );

    const closeButton = document.getElementById(
        "closeCivilisationSearch"
    );

    const searchInput = document.getElementById(
        "civilisationSearch"
    );

    if (!searchInput) return;

    if (openButton && searchPanel) {

        openButton.addEventListener("click", function() {

            searchPanel.hidden = false;
            searchPanel.classList.add("active");

            setTimeout(() => searchInput.focus(), 100);

        });

    }

    if (closeButton && searchPanel) {

        closeButton.addEventListener("click", function() {

            searchPanel.classList.remove("active");
            searchPanel.hidden = true;

            searchInput.value = "";

            filterCivilisationCards("");

        });

    }

    searchInput.addEventListener("input", function() {

        filterCivilisationCards(this.value);

    });

}


function filterCivilisationCards(searchTerm) {

    const cards = document.querySelectorAll(".civilisation-card");

    const noResults = document.getElementById(
        "noCivilisationsFound"
    );

    let visibleCount = 0;

    const term = searchTerm.trim().toLowerCase();

    cards.forEach(card => {

        const searchableText = (
            (card.innerText || "") + " " +
            (card.dataset.search || "") + " " +
            (card.dataset.civilisation || "")
        ).toLowerCase();

        const matches = searchableText.includes(term);

        card.hidden = !matches;

        if (matches) visibleCount++;

    });

    if (noResults) {
        noResults.hidden = visibleCount !== 0;
    }

}


/* =========================================================
   10. CATEGORY NAVIGATION
========================================================= */

function setupCivilisationCategories() {

    const categoryLinks = document.querySelectorAll(
        "[data-category-target]"
    );

    categoryLinks.forEach(link => {

        if (link.dataset.categoryReady === "true") return;

        link.dataset.categoryReady = "true";

        link.addEventListener("click", function(event) {

            event.preventDefault();

            const targetId = this.dataset.categoryTarget;

            const target = document.getElementById(targetId);

            if (!target) {
                console.warn(
                    "Category section not found:",
                    targetId
                );
                return;
            }

            target.scrollIntoView({
                behavior: "smooth",
                block: "start"
            });

        });

    });

}


/* =========================================================
   11. INFORMATION MODAL
========================================================= */

function setupCivilisationInfoModal() {

    const openButton = document.getElementById(
        "civilisationInfoBtn"
    );

    const modal = document.getElementById(
        "civilisationInfoModal"
    );

    const closeButton = document.getElementById(
        "closeCivilisationInfo"
    );

    if (!openButton || !modal) return;

    if (openButton.dataset.modalReady === "true") return;

    openButton.dataset.modalReady = "true";

    openButton.addEventListener("click", function() {

        modal.hidden = false;
        modal.classList.add("active");

    });

    if (closeButton) {

        closeButton.addEventListener("click", function() {

            modal.classList.remove("active");
            modal.hidden = true;

        });

    }

    modal.addEventListener("click", function(event) {

        if (event.target === modal) {

            modal.classList.remove("active");
            modal.hidden = true;

        }

    });

}


/* =========================================================
   12. KEYBOARD CONTROLS
========================================================= */

function setupCivilisationKeyboard() {

    if (document.body.dataset.keyboardReady === "true") return;

    document.body.dataset.keyboardReady = "true";

    document.addEventListener("keydown", function(event) {

        if (event.key === "Escape") {

            closeCivilisationDetails();

            const searchPanel = document.getElementById(
                "civilisationSearchPanel"
            );

            if (searchPanel) {
                searchPanel.classList.remove("active");
                searchPanel.hidden = true;
            }

            const infoModal = document.getElementById(
                "civilisationInfoModal"
            );

            if (infoModal) {
                infoModal.classList.remove("active");
                infoModal.hidden = true;
            }

        }

    });

}


/* =========================================================
   13. INITIALISE THE PAGE
========================================================= */

function initialiseCivilisationsPage() {

    if (
        typeof CIVILISATIONS_DATA === "undefined" ||
        !CIVILISATIONS_DATA ||
        typeof CIVILISATIONS_DATA !== "object" ||
        Array.isArray(CIVILISATIONS_DATA)
    ) {

        console.error(
            "CIVILISATIONS_DATA is missing or incorrectly formatted."
        );

        return;
    }

    addCivilisationDetailStyles();

    createCivilisationDetailWindow();

    setupLearnMoreButtons();

    setupCivilisationSearch();

    setupCivilisationCategories();

    setupCivilisationInfoModal();

    setupCivilisationKeyboard();

    console.log(
        "IQRANIX Civilisations loaded:",
        Object.keys(CIVILISATIONS_DATA).length,
        "historical entries."
    );

}


/* =========================================================
   14. START WHEN HTML IS READY
========================================================= */

if (document.readyState === "loading") {

    document.addEventListener(
        "DOMContentLoaded",
        initialiseCivilisationsPage
    );

} else {

    initialiseCivilisationsPage();

}

