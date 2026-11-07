package com.erezlon.muse

import android.app.Application
import com.erezlon.muse.ai.ClaudeService
import com.erezlon.muse.autocorrect.AutocorrectEngine
import com.erezlon.muse.autocorrect.Corrector
import com.erezlon.muse.autocorrect.Lexicon
import com.erezlon.muse.autocorrect.PersonalModel
import com.erezlon.muse.data.DocumentStore
import com.erezlon.muse.data.SettingsStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import java.io.File

class MuseApp : Application() {
    lateinit var container: AppContainer
        private set

    override fun onCreate() {
        super.onCreate()
        container = AppContainer(this)
    }
}

/** The app's shared objects: settings, documents, the autocorrect and the AI client. */
class AppContainer(private val app: Application) {
    val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    val settings = SettingsStore(app)
    val documents = DocumentStore(File(app.filesDir, "docs"), scope)
    val claude = ClaudeService { settings.apiKey() }
    val personal: PersonalModel = loadPersonal()

    private val _engine = MutableStateFlow<AutocorrectEngine?>(null)
    /** Null until the dictionary has loaded (a moment after launch). */
    val engine: StateFlow<AutocorrectEngine?> = _engine

    private val personalFile get() = File(app.filesDir, "autocorrect.json")

    init {
        scope.launch {
            val lexicon = withContext(Dispatchers.IO) { app.assets.open("words_en.txt").use { Lexicon.load(it) } }
            val engine = AutocorrectEngine(Corrector(lexicon, personal), personal, settings.settings.value.autocorrect)
            _engine.value = engine
            launch { settings.settings.collect { engine.settings = it.autocorrect } }
        }
        // Save what the autocorrect learns, a little after it changes.
        scope.launch {
            while (isActive) {
                delay(3000)
                if (personal.dirty) savePersonal()
            }
        }
    }

    private fun loadPersonal(): PersonalModel =
        runCatching { if (personalFile.exists()) PersonalModel.fromJson(personalFile.readText()) else PersonalModel() }
            .getOrElse { PersonalModel() }

    suspend fun savePersonal() = withContext(Dispatchers.IO) {
        val json = synchronized(personal) { personal.toJson().also { personal.markSaved() } }
        val tmp = File(personalFile.parentFile, "autocorrect.json.tmp")
        tmp.writeText(json)
        tmp.renameTo(personalFile)
    }
}
