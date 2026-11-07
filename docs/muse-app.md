# Muse: the writing app

`writer-android/` is **Muse**, a native Android app (Kotlin, Jetpack Compose,
Material 3) for writing poems and other text faster. It is separate from the
PetAuto apps and shares no code with them; it lives in this repository because
the repository is where the CI and release signing already are. CI builds the
APK on every push that touches `writer-android/` (`.github/workflows/muse-android.yml`,
artifact `Muse-test-apk`), and a signed release when the same signing secrets as
the PetAuto apps are set (`Muse-release`).

Two things make it fast:

1. **AI help that knows what kind of text you are writing** (Claude, through
   your own Anthropic API key).
2. **An autocorrect that learns how you write**, on the phone, with nothing
   sent anywhere.

## Kinds of text

Every piece has a kind, chosen when it is created and changeable from the chip
in the editor's title bar: poem (free verse, rhymed, sonnet, haiku, limerick,
ballad, prose poem), song lyrics (by genre), short story, letter, email, essay,
speech or toast, social post, journal, note. The kind changes the AI's guidance
(what a poem needs is not what an email needs), the quick actions it offers, how
much "Continue" writes, and the placeholder text.

## AI actions

The row of chips above the keyboard:

- **Continue:** writes the next bit from the cursor, in the voice of the piece
  so far; text after the cursor is given to the model so the insert still fits.
- **Next line** (poems, lyrics): six options for the next line; tap one to add it.
- **Rhymes** (poems, lyrics): fifteen rhymes and slant rhymes for the last word
  of the line the cursor is on, chosen to suit the mood; tap one to insert it.
- **Rewrite:** clearer, more vivid, shorter, longer, more formal, more casual,
  more emotional, simpler words, funnier, more polished. Works on the selection
  if there is one, otherwise on the whole piece.
- **Draft…:** a complete piece from a short brief ("a birthday poem for my
  sister Dana, who loves the sea and bad puns"), building on any notes already
  in the editor.
- **Titles:** eight titles; tap one to use it.
- **Proofread:** spelling, grammar and punctuation only, keeping every stylistic
  choice.
- **Ask…:** any instruction, applied to the selection or the piece.

Results stream into a bottom sheet with Insert / Replace / Copy / Again. Nothing
touches the piece until you accept it.

**Learning your voice.** With "Learn my voice from past pieces" on (the
default), each request includes up to three of your recent pieces of the same
kind, marked as voice examples only, so the model writes like you rather than
like itself. Settings also has a free-text "About your writing" box that is added
to every request.

**Model and key.** Muse talks to the Anthropic API directly with the official
Anthropic Java SDK. You paste an API key from console.anthropic.com in Settings;
it is encrypted with a key held in the Android Keystore and excluded from
backups. The default model is Claude Opus 5.5; Sonnet 5.5 and Haiku 5.5 are
there for speed and cost. Quick actions (next line, rhymes, titles) run at low
effort; drafts and rewrites at medium. Requests opt into Anthropic's server-side
refusal fallback (`fallbacks: "default"`), so a safety decline on the chosen
model is retried on another model inside the same call; if the whole chain
declines, the sheet says so.

## Autocorrect that learns

The engine is pure Kotlin (`autocorrect/`), tested on the JVM, and runs
entirely on the phone. The keyboard's own autocorrect is switched off in the
editor so the two do not fight.

**What it does while you type**

- When you end a word with a space or punctuation, a misspelt word is replaced
  (if "Fix words as I type" is on). The strip shows an **Undo** chip, and one
  backspace right after the correction puts your word back.
- The strip above the keyboard shows up to three suggestions: completions of
  the word you are on, corrections for it, or (after a space) the words you
  usually type next. Tap one to use it.

**How it decides.** Candidates come from a 55,000-word English list ordered by
frequency (from `wordfreq`, with common misspellings removed) plus your own
words. Each candidate is scored as a log-probability: how common the word is,
how cheap the edit from what you typed is (a neighbouring key, a doubled letter
or two swapped letters cost less than a full edit, and the first letter is
rarely wrong), whether you have typed that word after the previous one before,
and what you have accepted or undone before. A correction is applied only when
the best candidate is close enough, common enough, and clearly ahead of the
runner-up; "How eager" in Settings (conservative / balanced / eager) sets those
thresholds. Shouting (ALL CAPS), words with digits, and words shorter than
three letters are never touched, except `i` → `I` and missing apostrophes such
as `dont` → `don't`.

**What it learns** (all in `autocorrect.json` in the app's private storage):

- **Your words.** Every word you type and leave is counted; after two uses it
  is part of your vocabulary and never corrected (names, slang, invented words).
  Add words by hand under Settings → _Words and corrections Muse has learned_.
- **Your word pairs.** Which word follows which, for the next-word predictions
  and as a tie-breaker between candidates.
- **Corrections you keep.** An accepted correction gets a bonus next time, even
  from a distance the engine would not otherwise consider (so `thx` → `thanks`
  works once you have picked it).
- **Corrections you undo.** An undone correction is never made again; undoing
  the same one twice adds the typed word to your vocabulary.

The _Learned_ screen lists all of it with a remove button per entry, and a
"Forget all". "Learn from my typing" switches the learning off.

## Where things are

| Path                                              | What                                                                                                                                                                                              |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/src/main/java/com/erezlon/muse/autocorrect/` | The engine: `Lexicon` (dictionary), `PersonalModel` (what is learned), `EditDistance` + `KeyboardLayout` (how far a typo is), `Corrector` (scoring), `AutocorrectEngine` (edits, undo, the strip) |
| `app/src/main/java/com/erezlon/muse/ai/`          | `Prompts` (one system prompt per kind of text, one user message per action) and `ClaudeService` (streaming through the SDK)                                                                       |
| `app/src/main/java/com/erezlon/muse/data/`        | Documents (one JSON file each), settings, the encrypted API key, the text types                                                                                                                   |
| `app/src/main/java/com/erezlon/muse/ui/`          | Library, editor, settings and learned-words screens                                                                                                                                               |
| `app/src/main/assets/words_en.txt`                | The word list, most common first                                                                                                                                                                  |
| `app/src/test/`                                   | JUnit tests for the autocorrect: typos, undo, learning, the strip                                                                                                                                 |

## Building

Android Studio opens `writer-android/` directly. From the command line:

```bash
cd writer-android
./gradlew testDebugUnitTest      # the autocorrect tests
./gradlew assembleDebug          # app/build/outputs/apk/debug/app-debug.apk
```

Android 8.0 (API 26) and later. The repositories list Google's mirror of Maven
Central before Maven Central itself, because repo1.maven.org rate-limits shared
addresses and cold builds were failing with HTTP 429.

## Not done yet

- English only: the dictionary and keyboard layout are English/QWERTY. Other
  languages get the AI help and the learned words, but no built-in dictionary.
- No ghost-text (inline grey) suggestions; AI results go through the sheet.
- No cloud sync; pieces live on the phone (and in Android backups).
