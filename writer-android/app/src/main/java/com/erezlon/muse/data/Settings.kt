package com.erezlon.muse.data

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import com.erezlon.muse.autocorrect.Aggressiveness
import com.erezlon.muse.autocorrect.AutocorrectSettings
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Claude models the user can pick. Opus 5.5 is the default; the others trade quality for speed and cost. */
enum class AiModel(val id: String, val label: String, val note: String) {
    OPUS("claude-opus-5-5", "Claude Opus 5.5", "Best writing (default)"),
    SONNET("claude-sonnet-5-5", "Claude Sonnet 5.5", "Faster, cheaper"),
    HAIKU("claude-haiku-5-5", "Claude Haiku 5.5", "Fastest, cheapest");

    companion object {
        fun of(id: String?) = entries.firstOrNull { it.id == id } ?: OPUS
    }
}

data class AppSettings(
    val autocorrect: AutocorrectSettings = AutocorrectSettings(),
    val model: AiModel = AiModel.OPUS,
    /** Send recent pieces of the same type so the AI writes in the user's voice. */
    val styleExamples: Boolean = true,
    /** Free text about how the user likes to write, added to every AI request. */
    val voiceNotes: String = "",
    val serifEditor: Boolean = true,
    val editorTextSize: Int = 18,
)

/** Settings in SharedPreferences; the API key in a second file, encrypted with a key held in the Android Keystore. */
class SettingsStore(context: Context) {
    private val prefs: SharedPreferences = context.getSharedPreferences("muse_settings", Context.MODE_PRIVATE)
    private val secure: SharedPreferences = context.getSharedPreferences("muse_secure", Context.MODE_PRIVATE)

    private val _settings = MutableStateFlow(read())
    val settings: StateFlow<AppSettings> = _settings

    private val _hasApiKey = MutableStateFlow(secure.contains(KEY_API))
    val hasApiKey: StateFlow<Boolean> = _hasApiKey

    private fun read(): AppSettings = AppSettings(
        autocorrect = AutocorrectSettings(
            enabled = prefs.getBoolean("ac_enabled", true),
            autoApply = prefs.getBoolean("ac_auto", true),
            learn = prefs.getBoolean("ac_learn", true),
            aggressiveness = runCatching { Aggressiveness.valueOf(prefs.getString("ac_level", null) ?: "") }.getOrDefault(Aggressiveness.BALANCED),
        ),
        model = AiModel.of(prefs.getString("model", null)),
        styleExamples = prefs.getBoolean("style_examples", true),
        voiceNotes = prefs.getString("voice_notes", "") ?: "",
        serifEditor = prefs.getBoolean("serif", true),
        editorTextSize = prefs.getInt("text_size", 18),
    )

    fun update(change: (AppSettings) -> AppSettings) {
        val s = change(_settings.value)
        prefs.edit()
            .putBoolean("ac_enabled", s.autocorrect.enabled)
            .putBoolean("ac_auto", s.autocorrect.autoApply)
            .putBoolean("ac_learn", s.autocorrect.learn)
            .putString("ac_level", s.autocorrect.aggressiveness.name)
            .putString("model", s.model.id)
            .putBoolean("style_examples", s.styleExamples)
            .putString("voice_notes", s.voiceNotes)
            .putBoolean("serif", s.serifEditor)
            .putInt("text_size", s.editorTextSize)
            .apply()
        _settings.value = s
    }

    fun apiKey(): String? {
        val stored = secure.getString(KEY_API, null) ?: return null
        return runCatching { KeystoreCrypto.decrypt(stored) }.getOrNull()
    }

    fun setApiKey(key: String?) {
        if (key.isNullOrBlank()) {
            secure.edit().remove(KEY_API).apply()
        } else {
            secure.edit().putString(KEY_API, KeystoreCrypto.encrypt(key.trim())).apply()
        }
        _hasApiKey.value = !key.isNullOrBlank()
    }

    companion object {
        private const val KEY_API = "anthropic_api_key"
    }
}

/** AES-GCM with a key that never leaves the Android Keystore. */
object KeystoreCrypto {
    private const val ALIAS = "muse_secrets"
    private const val TRANSFORMATION = "AES/GCM/NoPadding"

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getEntry(ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return gen.generateKey()
    }

    fun encrypt(plain: String): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val iv = cipher.iv
        val bytes = cipher.doFinal(plain.toByteArray(Charsets.UTF_8))
        return Base64.encodeToString(iv, Base64.NO_WRAP) + ":" + Base64.encodeToString(bytes, Base64.NO_WRAP)
    }

    fun decrypt(stored: String): String {
        val (ivPart, dataPart) = stored.split(":", limit = 2)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, Base64.decode(ivPart, Base64.NO_WRAP)))
        return String(cipher.doFinal(Base64.decode(dataPart, Base64.NO_WRAP)), Charsets.UTF_8)
    }
}
