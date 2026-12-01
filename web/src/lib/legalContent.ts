export type LegalDocKind = "terms" | "rules" | "privacy" | "dmca";

export interface LegalSection {
  badge: string;
  heading: string;
  points: string[];
}

export interface LegalDocData {
  title: string;
  subtitle: string;
  updatedAt: string;
  sections: LegalSection[];
  kzSummary?: {
    title: string;
    points: string[];
  };
}

export const SUPPORT_EMAIL = "support_koma@proton.me";

export const LEGAL_DOCS_RU: Record<LegalDocKind, LegalDocData> = {
  terms: {
    title: "Пользовательское соглашение и дисклеймеры",
    subtitle:
      "Условия использования платформы авторской манги, комиксов, вебтунов, ранобэ и визуальных новелл KOMA",
    updatedAt: "Редакция от 1 декабря 2026 г.",
    sections: [
      {
        badge: "Раздел 01",
        heading: "Статус площадки и условия доступа",
        points: [
          "Роль KOMA: платформа предоставляет исключительно технические инструменты для создания, хранения, вёрстки и публикации графических, текстовых и интерактивных историй. KOMA не выступает автором, издателем или редакцией пользовательских произведений.",
          "Акцепт оферты: регистрация аккаунта, использование конструктора или чтение материалов означают полное согласие с настоящим Соглашением. Администрация вправе обновлять редакцию Соглашения с публикацией актуального текста на сайте.",
          "Возрастной порог: минимальный возраст для самостоятельной регистрации — 14 лет. Доступ к произведениям с маркировкой 18+ разрешён строго совершеннолетним пользователям (18+) после подтверждения возрастного предупреждения.",
        ],
      },
      {
        badge: "Раздел 02",
        heading: "Интеллектуальная собственность и права на контент",
        points: [
          "Права остаются за автором: исключительные права на тексты, сценарии, иллюстрации, спрайты, музыку и персонажей полностью принадлежат их создателям.",
          "Лицензия для работы площадки: загружая произведение, автор предоставляет KOMA бесплатную неисключительную лицензию на техническую обработку (нарезку на тайлы, сжатие в WebP/AVIF, генерацию превью и электронных форматов), хранение на серверах, показ читателям в каталоге и использование обложек/фрагментов в подборках и анонсах самой площадки.",
          "Права на экспортные файлы: автор вправе в любой момент свободно скачивать свои работы через встроенные инструменты экспорта (HTML5, исходники Ren'Py, EPUB, FB2, DOCX, TXT, JSON/ZIP-бэкапы) и публиковать их на сторонних площадках вроде itch.io или Author.Today. Исходный код самой платформы и редактора KOMA остаётся собственностью владельца сервиса.",
          "Гарантия чистоты прав (антипиратство): пользователь подтверждает, что публикует собственный оригинальный контент или обладает разрешением правообладателя. Запрещена загрузка чужих коммерческих переводов, сканов лицензированной манги, чужих иллюстраций и музыки без лицензии.",
        ],
      },
      {
        badge: "Раздел 03",
        heading: "Требования к контенту, возрастные рейтинги и модерация",
        points: [
          "Обязательная маркировка: автор обязан самостоятельно и достоверно указывать возрастной рейтинг (6+, 12+, 16+, 18+) и предупреждения о чувствительных темах до публикации главы.",
          "Запрещённый контент (под любым рейтингом): порнография, материалы с эксплуатацией несовершеннолетних, призывы к насилию, терроризму и экстремизму, пропаганда наркотиков и суицида, пропаганда нетрадиционных сексуальных отношений среди несовершеннолетних, публикация персональных данных третьих лиц без их согласия (доксинг), спам и вредоносные скрипты.",
          "Полномочия модерации: администрация вправе без предварительного уведомления скорректировать возрастной рейтинг тайтла, применить принудительное размытие обложки при нарушении правил оформления, ограничить показ произведения по геолокации для отдельных стран либо удалить контент и заблокировать аккаунт при нарушении правил или получении предписания уполномоченного госоргана.",
        ],
      },
      {
        badge: "Раздел 04",
        heading: "Финансы, добровольные донаты и платные функции",
        points: [
          "Добровольные пожертвования: донаты на поддержку серверов и развитие KOMA являются безвозмездными и невозвратными и не предоставляют пользователю прав на управление платформой или особых привилегий, если иное прямо не указано при переводе. Прямые донат-ссылки авторов (Boosty, Tribute, DonationAlerts, Kaspi, Ko-fi) работают без комиссии KOMA.",
          "Будущая монетизация: платформа оставляет за собой право вводить дополнительные платные подписки (расширенное хранилище, Pro-инструменты для авторов), платный доступ к главам или комиссию за приём платежей при сохранении базового бесплатного функционала в рамках действующих тарифов.",
        ],
      },
      {
        badge: "Раздел 05",
        heading: "Ограничение ответственности («Как есть» / As Is)",
        points: [
          "Принцип «As Is»: веб-приложение и конструктор предоставляются «как есть». Администрация не гарантирует бесперебойную работу без технических сбоев и не несёт ответственности за случайную утрату черновиков, настоятельно рекомендуя авторам регулярно выгружать локальные резервные копии (JSON/ZIP/DOCX) через встроенный экспорт.",
          "Ответственность за пользовательский контент: всю юридическую и финансовую ответственность перед третьими лицами и государственными органами за содержание опубликованных произведений, комментариев и внешних ссылок в профиле несёт разместивший их пользователь.",
        ],
      },
      {
        badge: "Раздел 06",
        heading: "Специфика законодательства Республики Казахстан",
        points: [
          "Применимое право и досудебный порядок: к настоящему Соглашению применяется законодательство Республики Казахстан, включая Закон РК «Об онлайн-платформах и онлайн-рекламе». Все споры подлежат обязательному досудебному урегулированию путём направления мотивированной претензии на официальный адрес support_koma@proton.me.",
          "Механизм жалоб и предписания: на странице каждого произведения встроена кнопка жалобы на противоправный контент; администрация рассматривает обращения пользователей и реагирует на предписания уполномоченного органа РК в установленные законом сроки.",
          "Прозрачность каталога и рекомендаций: каталог формируется по понятным параметрам (дата выхода, популярность, формат, жанровые теги и язык); пользователь может просматривать и фильтровать каталог без принудительного поведенческого профайлинга.",
          "Маркировка рекламы: любая будущая онлайн-реклама и спонсорские интеграции на платформе подлежат обязательной явной маркировке в соответствии с требованиями Закона РК «Об онлайн-платформах и онлайн-рекламе».",
        ],
      },
    ],
    kzSummary: {
      title: "Қысқаша мазмұны (Қазақстан Республикасының заңнамасына сәйкес)",
      points: [
        "KOMA — авторлық манга, комикс, вебтун, ранобэ және визуалды новеллаларды жариялауға арналған техникалық онлайн-платформа. Шығармалардың барлық авторлық құқықтары авторлардың өздерінде сақталады.",
        "Платформада заңсыз контент, плагиат, зорлық-зомбылыққа шақыру, экстремизм, есірткі мен суицидті насихаттау, сондай-ақ кәмелетке толмағандарға зиян келтіретін материалдарды жариялауға тыйым салынады. 18+ материалдар тек кәмелетке толғандарға арналған.",
        "Құқық бұзушылық немесе шағымдар бойынша сайттағы «Шағымдану» батырмасы арқылы немесе support_koma@proton.me ресми электрондық поштасына хабарласуға болады. Барлық даулар ҚР заңнамасы бойынша сотқа дейінгі тәртіппен қаралады.",
      ],
    },
  },
  privacy: {
    title: "Политика конфиденциальности",
    subtitle:
      "Какие данные собирает KOMA, как они защищены, правила хранения в РК и удаление аккаунта",
    updatedAt: "Редакция от 1 декабря 2026 г.",
    sections: [
      {
        badge: "Раздел 01",
        heading: "Какие данные собирает KOMA и зачем",
        points: [
          "Данные учётной записи: адрес электронной почты, логин (@username), отображаемое имя, криптографический хеш пароля (Argon2id) либо идентификатор OAuth-провайдера, аватар, баннер и указанные пользователем ссылки на соцсети — для авторизации, отображения авторства и защиты профиля.",
          "Пользовательский контент и активность: загруженные главы, тексты ранобэ, сценарии, иллюстрации, спрайты, аудиофайлы, закладки, списки чтения, фавориты, открытые финалы, достижения, комментарии, оценки и прогресс чтения — для работы конструктора, синхронизации между устройствами и формирования каталога.",
          "Технические данные: IP-адрес, тип браузера и ОС (User-Agent), дата и время запросов, журналы ошибок — для защиты от DDoS и спама, применения региональных ограничений и отладки сбоев. При загрузке картинок EXIF- и GPS-метаданные автоматически удаляются.",
          "Платёжная информация (на будущее): при отправке донатов или оплате платных функций KOMA получает от платёжного шлюза только статус операции, сумму и идентификатор транзакции, никогда не собирая и не храня реквизиты банковских карт.",
        ],
      },
      {
        badge: "Раздел 02",
        heading: "Cookies, localStorage и IndexedDB",
        points: [
          "Технические данные в браузере: HttpOnly cookie сессий авторизации (SHA-256), выбранная тема оформления и палитра, язык интерфейса (RU/EN), локальный прогресс в автономных HTML5-билдах и резервное автосохранение черновиков глав в localStorage/IndexedDB для защиты от потери текста при обрыве связи.",
          "Обезличенная аналитика: агрегированная статистика просмотров глав и популярности разделов; пользователь может ограничить необязательные cookie через «Настройки cookie» в подвале сайта или в настройках браузера.",
        ],
      },
      {
        badge: "Раздел 03",
        heading: "Хранение, защита и трансграничная передача данных",
        points: [
          "Технические меры защиты: шифрование трафика по HTTPS/TLS, хеширование паролей Argon2id, разграничение прав доступа к базам данных и принудительное завершение сессий при смене пароля или блокировке.",
          "Локализация баз данных граждан РК (ст. 12 Закона РК № 94-V): базы данных, содержащие персональные данные граждан Республики Казахстан (email и учётные идентификаторы), подлежат хранению на серверах, физически расположенных на территории РК; обезличенные медиафайлы (тайлы изображений, аудио) могут доставляться через глобальное объектное хранилище и CDN.",
          "Трансграничная передача: для быстрой доставки медиафайлов, отправки сервисных писем и обработки платежей технические данные могут передаваться зарубежным инфраструктурным провайдерам (облачным хранилищам, CDN, почтовым сервисам). Регистрируясь и отмечая чекбокс согласия, пользователь даёт согласие на такую передачу.",
        ],
      },
      {
        badge: "Раздел 04",
        heading: "Передача данных третьим лицам",
        points: [
          "KOMA никогда не продаёт и не передаёт персональные данные пользователей рекламным брокерам и сторонним маркетинговым сетям.",
          "Передача допускается исключительно техническим подрядчикам (хостинг, CDN, транзакционная почта, платёжные агрегаторы) в минимальном объёме для работы сервиса, либо по официальному мотивированному запросу уполномоченных государственных органов Республики Казахстан в порядке, установленном законом.",
        ],
      },
      {
        badge: "Раздел 05",
        heading: "Права пользователя и удаление аккаунта",
        points: [
          "В соответствии с законодательством РК пользователь вправе запросить сведения об обрабатываемых данных, исправить их, отозвать согласие и потребовать удаления аккаунта. Срок рассмотрения официальных обращений — до 15 рабочих дней.",
          "Самостоятельное управление: вы можете в любой момент изменить данные профиля, выгрузить все свои произведения через экспорт (JSON / ZIP / DOCX / EPUB) или мгновенно удалить аккаунт кнопкой «Удалить аккаунт» в настройках профиля.",
          "Последствия удаления аккаунта: при удалении учётной записи личные данные профиля (email, хеш пароля, активные сессии, привязки), собственные черновики и публичные комментарии аккаунта безвозвратно удаляются из базы данных.",
          "Контактный адрес по вопросам персональных данных: support_koma@proton.me.",
        ],
      },
    ],
  },
  rules: {
    title: "Правила сообщества KOMA",
    subtitle:
      "Культура общения, стандарты оформления тайтлов, честная игра и прозрачная лестница санкций",
    updatedAt: "Редакция от 1 декабря 2026 г.",
    sections: [
      {
        badge: "Раздел 01",
        heading: "Культура комментариев и анти-спойлер этикет",
        points: [
          "Критика работы, а не автора: разрешено конструктивно обсуждать сюжет, темп, рисовку и логику героев, но запрещены прямые оскорбления, травля, токсичный хейт, дискриминация и провокации конфликтов.",
          "Обязательные спойлер-теги: любые раскрытия концовок, секретных веток визуальных новелл и поворотов из свежих или непереведённых глав необходимо прятать под тег ||спойлер|| (или кнопку «Спойлер»).",
          "Никакого спама и самопиара: запрещены флуд, бессмысленные наборы символов ради накрутки активности, фишинговые ссылки и несогласованная реклама своих тайтлов или каналов в чужих комментариях.",
        ],
      },
      {
        badge: "Раздел 02",
        heading: "Качество оформления и честная маркировка тайтлов",
        points: [
          "Корректный возрастной рейтинг: автор обязан честно указать рейтинг (6+, 12+, 16+, 18+) и предупреждения о чувствительных темах (насилие, хоррор, тяжёлая драма). Занижение рейтинга ради охватов ведёт к скрытию тайтла до исправления.",
          "Цензура на обложках и в тизерах: даже у произведений 18+ обложка, баннер и кадр-тизер в общей ленте не должны содержать откровенной наготы или шок-контента (обложки в каталоге не размываются, а предупреждение 18+ показывается при заходе на тайтл).",
          "Запрет «глав-пустышек» и кликбейта: нельзя выкладывать пустые главы с текстом «продолжение завтра, ставьте лайки», перезаливать одну и ту же главу ради поднятия в «Новинках» или ставить чужие арты на обложку.",
          "Прозрачность по ИИ и соавторам: при использовании генеративных нейросетей для артов или текста автор обязан указать соответствующий тег, а при командной работе — честно отметить вклад участников.",
        ],
      },
      {
        badge: "Раздел 03",
        heading: "Уважение к авторскому труду",
        points: [
          "Только оригинальные работы или разрешённые переводы: запрещён перезалив чужих комиксов, манги, ранобэ и чужих переводов без согласия их создателей.",
          "Правила для фан-работ: фанфики, додзинси и фанарты по известным вселенным разрешены, если они не выдаются за официальный релиз и не нарушают законные требования правообладателей.",
        ],
      },
      {
        badge: "Раздел 04",
        heading: "Честная игра: оценки, джемы и коллаборации",
        points: [
          "Запрет накруток: нельзя создавать твинк-аккаунты для накрутки лайков, сердечек в комментариях и просмотров, устраивать взаимный обмен оценками или организовывать массовое занижение рейтинга (рейды).",
          "Регламент джемов: участники конкурсов обязаны соблюдать тему и сроки; запрещено подавать старые, заранее опубликованные проекты под видом новых, если правилами джема не указано иное.",
          "Порядок на доске коллабораций: запрещены фейковые объявления о наборе в команду, мошенничество и присвоение чужих наработок при совместном создании проекта.",
        ],
      },
      {
        badge: "Раздел 05",
        heading: "Понятная лестница санкций и порядок апелляций",
        points: [
          "Первое или незначительное нарушение (спойлер без тега, грубость, неверный рейтинг): удаление комментария, предупреждение или временное скрытие тайтла из каталога до исправления тегов и обложки.",
          "Повторное нарушение: временный запрет на комментарии (мут) или заморозка публикации новых глав на срок от 3 до 14 дней.",
          "Грубое или систематическое нарушение (пиратство, спам, травля, запрещённый контент): бессрочная блокировка аккаунта с немедленным завершением всех сессий.",
          "Порядок апелляции: если вы считаете решение модератора ошибочным или устранили нарушение, напишите на support_koma@proton.me или через форму поддержки, указав ваш логин (@username), ссылку на тайтл/комментарий и краткое пояснение.",
        ],
      },
    ],
  },
  dmca: {
    title: "Правообладателям (DMCA и авторские права)",
    subtitle: "Оперативное рассмотрение обращений о нарушении авторских прав",
    updatedAt: "Редакция от 1 декабря 2026 г.",
    sections: [
      {
        badge: "Порядок 01",
        heading: "Как подать жалобу правообладателю",
        points: [
          "Нажмите кнопку «Пожаловаться» на странице спорного произведения или отправьте обращение на support_koma@proton.me с указанием ссылки на оригинал, подтверждения авторства и спорных глав.",
        ],
      },
      {
        badge: "Порядок 02",
        heading: "Сроки рассмотрения и уведомление",
        points: [
          "Редакция KOMA рассматривает обоснованные обращения правообладателей в приоритетном порядке (до 24 часов), скрывает или удаляет спорные материалы и направляет загрузившему пользователю уведомление с причиной.",
        ],
      },
    ],
  },
};

export const LEGAL_DOCS_EN: Record<LegalDocKind, LegalDocData> = {
  terms: {
    title: "Terms of Service & Disclaimers",
    subtitle:
      "Terms of use for the KOMA manga, webtoon, light novel, and visual novel platform",
    updatedAt: "Last updated: December 1, 2026",
    sections: [
      {
        badge: "Section 01",
        heading: "Platform Status & Access Conditions",
        points: [
          "Role of KOMA: KOMA provides technical tools for authoring, storing, formatting, and publishing graphic, prose, and interactive stories. KOMA is not the author, publisher, or editorial owner of user-submitted works.",
          "Acceptance: registering an account, using the studio, or reading content constitutes acceptance of these Terms. Administration may update these Terms by publishing the revised version on the site.",
          "Age threshold: minimum age to register is 14 years. Access to 18+ works is strictly limited to adults (18+) after confirming the mandatory age gate.",
        ],
      },
      {
        badge: "Section 02",
        heading: "Intellectual Property & Content Rights",
        points: [
          "Creators retain full ownership: all exclusive rights to prose, scripts, artwork, sprites, music, and characters remain with their creators.",
          "Technical license: by uploading a work, the creator grants KOMA a free, non-exclusive license to process media (tile slicing, WebP/AVIF encoding, previews, e-book formatting), store files, display them in the catalog, and feature covers/excerpts in platform collections.",
          "Export rights: creators may freely export their works at any time (HTML5, Ren'Py, EPUB, FB2, DOCX, TXT, JSON/ZIP backups) and publish them externally (e.g. itch.io, RoyalRoad). The KOMA platform source code remains owned by the service operator.",
          "Anti-piracy warranty: uploaders confirm they own the rights or have explicit permission. Commercial scanlations, licensed manga rips, and unlicensed third-party art/music are prohibited.",
        ],
      },
      {
        badge: "Section 03",
        heading: "Content Standards, Age Ratings & Moderation",
        points: [
          "Mandatory labeling: creators must accurately set age ratings (6+, 12+, 16+, 18+) and content warnings before publishing.",
          "Prohibited content (under any rating): pornography, minor exploitation, incitement to violence/extremism, promotion of drugs or suicide, doxxing/personal data leaks, spam, and malicious scripts.",
          "Moderation authority: administration may adjust age ratings, restrict visibility by region, hide/remove violating works, or ban accounts upon rule violations or lawful government orders.",
        ],
      },
      {
        badge: "Section 04",
        heading: "Donations & Future Monetization",
        points: [
          "Voluntary donations: tips supporting KOMA servers are voluntary and non-refundable and grant no governance rights. Direct creator tip links carry 0% KOMA commission.",
          "Future paid features: KOMA reserves the right to introduce optional paid subscriptions (extra storage, Pro creator tools) or paid chapter access while keeping core features transparent under active plans.",
        ],
      },
      {
        badge: "Section 05",
        heading: "Limitation of Liability ('As Is')",
        points: [
          "As-Is service: KOMA is provided 'as is' without guarantee of uninterrupted operation. Administration is not liable for accidental draft loss and strongly recommends regular local JSON/ZIP/DOCX backups.",
          "User content liability: users bear full legal and financial responsibility for the content of their published works, comments, and external profile links.",
        ],
      },
      {
        badge: "Section 06",
        heading: "Republic of Kazakhstan Legal Provisions",
        points: [
          "Governing law & pre-trial resolution: governed by the laws of the Republic of Kazakhstan, including the Law on Online Platforms and Online Advertising. Pre-trial notices must be sent to support_koma@proton.me.",
          "Reporting & compliance: built-in content reporting is available on every title page; administration responds to user reports and lawful authority orders within statutory deadlines.",
          "Transparent catalog: catalog sorting is based on clear criteria (release date, popularity, format, tags, language) without forced behavioral profiling; any future online advertising will be clearly labeled.",
        ],
      },
    ],
    kzSummary: LEGAL_DOCS_RU.terms.kzSummary,
  },
  privacy: {
    title: "Privacy Policy",
    subtitle:
      "Data collected by KOMA, browser storage, Kazakhstan localization & cross-border transfers, and account deletion",
    updatedAt: "Last updated: December 1, 2026",
    sections: [
      {
        badge: "Section 01",
        heading: "What Data KOMA Collects & Why",
        points: [
          "Account data: email address, @username, display name, Argon2id password hash (or OAuth provider ID), avatar, banner, and optional social links — used for authentication, attribution, and account security.",
          "User content & activity: uploaded chapters, prose, scripts, artwork, audio, bookmarks, favorites, unlocked endings, achievements, comments, votes, and reading progress.",
          "Technical data: IP address, User-Agent, request timestamps, and error logs for DDoS/spam protection, regional compliance, and debugging. Image EXIF/GPS metadata is stripped automatically.",
          "Payment data (future): KOMA only receives transaction status, amount, and ID from payment gateways and never collects or stores bank card numbers.",
        ],
      },
      {
        badge: "Section 02",
        heading: "Cookies, localStorage & IndexedDB",
        points: [
          "Browser storage: HttpOnly session cookies, theme/palette preference, UI language (RU/EN), local progress in standalone HTML5 builds, and offline chapter draft autosaves in localStorage/IndexedDB.",
          "Aggregated analytics: anonymized page/chapter view stats; users can restrict non-essential cookies via Cookie Settings in the footer.",
        ],
      },
      {
        badge: "Section 03",
        heading: "Storage, Security & Cross-Border Transfer",
        points: [
          "Security measures: HTTPS/TLS encryption, Argon2id password hashing, access-controlled databases, and automatic session revocation on password change or ban.",
          "Kazakhstan data localization (Art. 12 of Law No. 94-V): databases storing personal data of Republic of Kazakhstan citizens are maintained on servers located in Kazakhstan, while anonymized media assets may be delivered via global object storage/CDN.",
          "Cross-border transfer: technical data required for CDN media delivery, transactional emails, or payments may be processed by international infrastructure providers with user consent granted upon registration.",
        ],
      },
      {
        badge: "Section 04",
        heading: "Third-Party Sharing",
        points: [
          "KOMA never sells or shares personal data with ad brokers.",
          "Data is shared only with essential technical infrastructure providers (hosting, CDN, email, payment processors) or upon lawful official request of Republic of Kazakhstan authorities.",
        ],
      },
      {
        badge: "Section 05",
        heading: "User Rights & Account Deletion",
        points: [
          "Users may request access, correction, consent withdrawal, or deletion of personal data (statutory response window: up to 15 business days under RK law).",
          "Self-service tools: export all works anytime (JSON/ZIP/DOCX/EPUB) or permanently delete your account in one click from Profile Settings.",
          "Deletion effect: profile personal data (email, password hash, sessions, links), drafts, and account comments are permanently deleted.",
          "Privacy contact: support_koma@proton.me.",
        ],
      },
    ],
  },
  rules: {
    title: "Community Rules",
    subtitle:
      "Discussion etiquette, title quality & rating standards, fair play, and transparent sanction ladder",
    updatedAt: "Last updated: December 1, 2026",
    sections: [
      {
        badge: "Section 01",
        heading: "Comment Culture & Anti-Spoiler Etiquette",
        points: [
          "Critique the work, not the creator: constructive discussion of story and art is welcome; insults, harassment, hate speech, and flamebait are prohibited.",
          "Mandatory spoiler tags: hide endings, secret VN routes, and plot twists behind ||spoiler|| tags.",
          "No spam or self-promo: flooding, phishing links, and advertising your own titles in other creators' comment sections are forbidden.",
        ],
      },
      {
        badge: "Section 02",
        heading: "Title Quality, Cover Standards & Honest Labeling",
        points: [
          "Accurate age rating: set 6+, 12+, 16+, or 18+ and content warnings honestly. Underrating a mature title leads to hiding until corrected.",
          "Clean covers & teasers: even for 18+ titles, covers, banners, and feed teasers must not depict explicit nudity or shock imagery (covers are not blurred in the catalog; 18+ titles display a warning gate on entry).",
          "No placeholder chapters or clickbait: empty 'coming soon' chapters, re-uploading to bump New Releases, and stolen cover art are removed.",
          "AI & co-author transparency: disclose generative AI usage with the appropriate tag and credit co-authors accurately.",
        ],
      },
      {
        badge: "Section 03",
        heading: "Respect for Creator Rights",
        points: [
          "Original works or authorized translations only: re-uploading others' comics, light novels, or translations without permission is banned.",
          "Fan works: fanfiction and doujinshi are permitted when clearly labeled as non-official and respectful of rights holders.",
        ],
      },
      {
        badge: "Section 04",
        heading: "Fair Play: Votes, Jams & Collaborations",
        points: [
          "No manipulation: alt accounts for vote/view boosting, vote-trading, and coordinated review bombing are prohibited.",
          "Jam rules: follow jam themes and deadlines; do not submit pre-existing published works as new entries unless allowed.",
          "Collab board integrity: fake recruitment posts, scams, and appropriating a teammate's work are strictly banned.",
        ],
      },
      {
        badge: "Section 05",
        heading: "Sanction Ladder & Appeals",
        points: [
          "First / minor offense (untagged spoiler, rudeness, wrong rating): comment removal, warning, or temporary catalog hiding until fixed.",
          "Repeat offense: temporary comment mute or chapter publishing freeze for 3–14 days.",
          "Severe / systematic offense (piracy, spam, harassment, illegal content): permanent account ban with immediate session revocation.",
          "Appeals: contact support_koma@proton.me or submit a support ticket with your @username, title/comment link, and explanation.",
        ],
      },
    ],
  },
  dmca: {
    title: "Copyright & DMCA",
    subtitle: "Priority takedown procedure for copyright holders",
    updatedAt: "Last updated: December 1, 2026",
    sections: [
      {
        badge: "Step 01",
        heading: "Submitting a Copyright Notice",
        points: [
          "Click 'Report' on the disputed title page or email support_koma@proton.me with a link to the original work and proof of authorship.",
        ],
      },
      {
        badge: "Step 02",
        heading: "Review Timeline",
        points: [
          "KOMA moderation reviews verified copyright claims within 24 hours, removes confirmed unauthorized uploads, and notifies the uploader with the exact reason.",
        ],
      },
    ],
  },
};
