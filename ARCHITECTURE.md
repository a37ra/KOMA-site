# KOMA — Архитектура платформы интерактивных комиксов, манги, манхвы и визуальных новелл

KOMA объединяет **4 визуальных формата** (постраничная манга RTL, вертикальная тайловая манхва, визуальная новелла с ветвлением и гибридный интерактивный комикс) поверх **единой графовой схемы данных** и общего ядра **Rust → WebAssembly**.

---

## 1. Структура монорепозитория

- `crates/koma-core/` — детерминированное ядро графа (`StoryGraph`), статический валидатор (`validate_graph`) и стейт-машина (`RuntimeSession`). Компилируется:
  - нативно как Rust-библиотека (`rlib`) в бэкенд `koma-server`;
  - в WebAssembly (`cdylib` → `web/src/wasm/koma-core/`) через `wasm-pack`.
- `crates/koma-media/` — вычислительный медиа-пайплайн на Rust:
  - бесшовная нарезка вертикальных полос на тайлы (`slice_strip`, порог склейки хвоста `< 160 px`);
  - SIMD-ресайз (`fast_image_resize` с фильтром `Lanczos3`) + многопоточность `rayon`;
  - кодирование адаптивных ширин `[480, 800, 1280]` в **WebP** (`webp`) и **AVIF** (`ravif` pure-Rust);
  - генерация ультралёгких плейсхолдеров **ThumbHash** (`thumbhash`);
  - встроенный процедурный генератор сцен (`demo_gen`) и бенчмарк (`run_media_benchmark`).
- `crates/koma-server/` — HTTP/SSE сервер на **Axum 0.8 + Tokio**:
  - двойной слой БД через `ProjectRepository`: **SQLite** (Zero-Docker из коробки) и **PostgreSQL JSONB + GIN-индекс** (`docker-compose.yml`);
  - двойной слой медиа-хранилища через `StorageBackend`: **локальная ФС** (`/media/...` с `Cache-Control: public, max-age=31536000, immutable`) и **S3-совместимое хранилище** (MinIO локально / Cloudflare R2 в проде);
  - асинхронная очередь задач обработки изображений с живым **SSE-стримом** прогресса (`GET /api/v1/media/jobs/{job_id}/events`);
  - автоматическое сидирование 4 витринных тайтлов всех форматов при первом старте.

---

## 2. Единая графовая схема (`StoryGraph`)

Все форматы описываются общим ориентированным графом в `crates/koma-core/src/schema.rs`:

- **`StoryGraph`**: `schemaVersion`, `entryNodeId`, `renderMode` (`mangaPagedRtl` | `manhwaScroll` | `visualNovel` | `hybridComic`), `variables` (`Bool` | `Int` | `Text`), `nodes`, `edges`.
- **`SceneNode`**: `id`, `title`, `kind` (`scene` | `choiceHub` | `checkpoint` | `ending`), `renderModeOverride` (позволяет переключать режим рендера прямо внутри главы — например, из скролла манхвы в новеллу), `editorPos` (координаты для `@xyflow/react`), `layers`, `onEnterActions`, `viewportTriggers`.
- **`LayerContent`**:
  - `tiledImage` — массив нарезанных тайлов `TileSlice` (`thumbhash` + `variants` WebP/AVIF на разные ширины) + `parallaxFactor`;
  - `dialogue` — реплика (`speechBubble` | `narrationBox` | `novelBox` | `sfxText`);
  - `audio` — фоновая/эмбиент дорожка с параметрами `crossfadeMs`;
  - `choiceOverlay` — точка отображения выборов.
- **`ViewportTrigger`**: привязанные к `scrollProgress` (`0.0..=1.0`) триггеры (`crossfadeAudio`, `revealLayer`, `gpuTransform`, `mutateState`).
- **`StoryEdge`**: `next` | `choice` | `autoCondition`, условие `Condition` (`Compare`, `And`, `Or`, `Not`), список `StateAction` (`Set`, `Add`, `Sub`, `Toggle`) и `priority` (больший приоритет оценивается первым).

---

## 3. Алгоритм валидации графа (`BFS + Co-reachability + Tarjan SCC`)

Реализован в `crates/koma-core/src/validator.rs` (`validate_graph`) и выполняется **и в браузере через WASM** (мгновенная подсветка проблем на холсте Студии), **и на сервере** при `POST /api/v1/projects/{slug}/chapters/{chapter_slug}/publish`:

1. **Структурная проверка**: `EMPTY_GRAPH`, `DUPLICATE_NODE_ID`, `DUPLICATE_EDGE_ID`, `MISSING_ENTRY_NODE`, `DANGLING_EDGE`.
2. **Статическая проверка переменных и типов**: `UNDECLARED_VARIABLE` и `VARIABLE_TYPE_MISMATCH` (например, `Add`/`Sub` или `<`/`>` для `Bool` блокируются ошибкой).
3. **Прямой обход (Forward BFS)** от `entryNodeId`: выделяет недостижимые сцены (`UNREACHABLE_NODE`, `Warning`) и достижимые нетерминальные узлы без исходящих рёбер (`DEAD_END_NODE`, `Error`), проверяет наличие финала (`NO_REACHABLE_ENDING`, `Error`).
4. **Обратный обход (Co-reachability BFS)** по транспонированному графу от всех достижимых `Ending` + **алгоритм Тарьяна (`tarjan_scc`)**:
   - цикл в сильно связной компоненте (SCC), из которого недостижим ни один `Ending` → `INFINITE_LOOP_TRAP` (`Error`);
   - цикл из безусловных `AutoCondition`-рёбер без участия читателя → `UNCONDITIONAL_AUTO_CYCLE` (`Error`);
   - возвращаемый цикл с выходом к финалу (например, осмотр улик) → `REVISITABLE_CYCLE` (`Info`).
5. **Перекрытие рёбер**: `SHADOWED_EDGE` (`Warning`), когда безусловное ребро `Next` или `AutoCondition` перекрывает по `priority` условное ребро того же типа.

---

## 4. Реальные результаты бенчмарка медиа-пайплайна

Замер выполнен в release-сборке (`cargo run --release -p koma-server -- benchmark`, отчёт сохранён в [`benchmarks/latest-report.json`](file:///d:/KOMA/benchmarks/latest-report.json)) на синтезированной полосе манхвы **`1280 × 13824 px` (`17.69 MP`, 12 тайлов по `1152 px`, 8 потоков Rayon)**:

| Метрика | Измеренное значение | Инженерный эффект |
| --- | --- | --- |
| Исходный PNG | `31.52 MiB` (`33 047 164` байт) | Базовый тяжёлый исходник автора |
| Нарезка на 12 тайлов (`slice_strip`) | `59.21 ms` | Мгновенное разбиение полотна |
| Скалярный `Lanczos3` ресайз (1 поток) | `1777.85 ms` | Базовый CPU-референс (12 тайлов × 3 ширины) |
| **SIMD (`fast_image_resize`) + Rayon ресайз** | **`104.54 ms`** | **Ускорение в `17.01×`** |
| Генерация ThumbHash (12 тайлов) | `49.47 ms` (`384` байта суммарно) | Мгновенные плейсхолдеры без скачков верстки (CLS = 0) |
| Кодирование WebP (все 36 вариантов) | `1050.68 ms` | Сверхбыстрый основной поток публикации |
| Кодирование AVIF (pure-Rust `ravif`, все 36 вариантов) | `28327.62 ms` | Вынесено в фоновую задачу с SSE-прогрессом |
| WebP `800w` (сумма 12 тайлов) | `45.55 KiB` (`46 642` байт) | **Экономия `99.86%`, сжатие `708.53×` от PNG** |
| AVIF `800w` (сумма 12 тайлов) | `30.55 KiB` (`31 282` байт) | **Экономия `99.91%`, сжатие `1056.43×` от PNG** |
| Пиковая видеопамять (VRAM) мобильного ридера | `67.50 MiB` → **`8.79 MiB`** | **Снижение в `7.68×`** (активное окно из 4 тайлов `800w` вместо целого полотна) |

> **Вывод по производительности**: кодирование WebP вместе с SIMD-ресайзом и ThumbHash занимает ~`1.2 с` для целой 17.7-мегапиксельной главы, а более тяжёлый pure-Rust AVIF (`~28.3 с`) выполняется асинхронно в фоне с отдачей статуса по SSE (`/api/v1/media/jobs/{job_id}/events`), не блокируя интерфейс автора.

---

## 5. Команды запуска и проверки

### Режим 1: Zero-Docker (локально «из коробки», SQLite + локальный CDN)
```powershell
# Сборка WASM-пакета (требуется перед сборкой фронта)
wasm-pack build crates/koma-core --target web --out-dir ../../web/src/wasm/koma-core

# Тесты всех крейтов workspace
cargo test --workspace

# Бенчмарк медиа-пайплайна (сохраняет benchmarks/latest-report.json)
cargo run --release -p koma-server -- benchmark

# Запуск бэкенда (при пустой БД автоматически сидирует 4 демо-проекта)
cargo run --release -p koma-server
```

### Режим 2: Production-подобный стек (PostgreSQL JSONB + MinIO S3)
```powershell
docker compose up -d
copy .env.example .env
# В .env раскомментируйте блок "Вариант 2: PostgreSQL + MinIO" и закомментируйте Вариант 1
cargo run --release -p koma-server
```

---

## 6. Палитры и дизайн-токены для фронтенда (Этап 2)

На фронтенде используется тёмная тема по умолчанию **Midnight Berry** и противоположная ей светлая тема **Wind Atrium** (с полным переключателем всех 3 палитр через CSS-переменные):

| Семантический токен | **Midnight Berry** (Default Dark) | **Wind Atrium** (Opposite Light) | **Quiet Grove** (Botanical Theme) |
| --- | --- | --- | --- |
| `--koma-bg-primary` | `#16202b` (Indigo Night) | `#e5e3de` (Cloud Milk) | `#dfdbd6` (Feather Beige) |
| `--koma-bg-surface` | `#114665` (Ocean Noir) | `#b9cece` (Frost Dew) | `#a6a495` (Stone) |
| `--koma-accent` | `#720f32` (Berry Wine) | `#95c8cc` (Cool Breeze) | `#375a17` (Herb Leaf) |
| `--koma-accent-soft` | `#7b445a` (Muted Mauve) | `#959595` (Mist Grey) | `#c2c08a` (Dusty Olive) |
| `--koma-text-primary` | `#d1d1d6` (Pale Ash) | `#5d5a53` (Warm Charcoal) | `#11201e` (Night Green) |
