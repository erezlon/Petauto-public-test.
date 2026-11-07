package com.erezlon.muse.ui

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.input.TextFieldValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.erezlon.muse.AppContainer
import com.erezlon.muse.ai.AiAction
import com.erezlon.muse.ai.AiEvent
import com.erezlon.muse.ai.ClaudeService
import com.erezlon.muse.ai.Prompts
import com.erezlon.muse.autocorrect.StripState
import com.erezlon.muse.data.Document
import com.erezlon.muse.data.TextType
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.FlowPreview
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.debounce
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** The AI's answer to one action, as it streams in. */
data class AiState(
    val action: AiAction,
    val text: String = "",
    val running: Boolean = true,
    val error: String? = null,
    val refused: Boolean = false,
    /** Where the cursor or selection was when the action started. */
    val anchor: TextRange,
) {
    val items: List<String> get() = if (action.list) Prompts.splitList(text) else emptyList()
}

@OptIn(FlowPreview::class)
class EditorViewModel(private val container: AppContainer, private val documentId: String) : ViewModel() {
    var doc by mutableStateOf<Document?>(null)
        private set
    var value by mutableStateOf(TextFieldValue(""))
        private set
    var title by mutableStateOf("")
        private set
    var strip by mutableStateOf(StripState.EMPTY)
        private set
    var ai by mutableStateOf<AiState?>(null)
        private set
    /** A short notice, e.g. "Corrected teh to the". */
    var notice by mutableStateOf<String?>(null)
        private set

    private var aiJob: Job? = null
    private var dirty = false

    init {
        viewModelScope.launch {
            val d = container.documents.documents.first { list -> list.any { it.id == documentId } }.first { it.id == documentId }
            doc = d
            title = d.title
            value = TextFieldValue(d.body, TextRange(d.body.length))
            // Autosave a moment after typing stops.
            launch {
                snapshotFlow { value.text to title }.distinctUntilChanged().debounce(700).collect { if (dirty) save() }
            }
            // The suggestion strip follows the cursor.
            launch {
                snapshotFlow { value.text to value.selection }.distinctUntilChanged().debounce(60).collect { (text, sel) ->
                    val engine = container.engine.value
                    strip = if (engine == null || !sel.collapsed) StripState.EMPTY else withContext(Dispatchers.Default) {
                        synchronized(container.personal) { engine.strip(text, sel.start) }
                    }
                }
            }
        }
    }

    fun onValueChange(new: TextFieldValue) {
        val old = value
        if (new.text != old.text) {
            dirty = true
            notice = null
            val engine = container.engine.value
            if (engine != null && new.selection.collapsed) {
                val result = synchronized(container.personal) { engine.onEdit(old.text, new.text, new.selection.start) }
                if (result != null) {
                    value = TextFieldValue(result.text, TextRange(result.cursor))
                    result.applied?.let { notice = "“${it.original}” → “${it.replacement}”" }
                    result.reverted?.let { notice = "Kept “${it.original}”" }
                    return
                }
            }
        }
        value = new
    }

    fun onTitleChange(t: String) { title = t; dirty = true }

    fun clearNotice() { notice = null }

    fun undoCorrection() {
        val engine = container.engine.value ?: return
        val r = synchronized(container.personal) { engine.undoPending(value.text, value.selection.start) } ?: return
        value = TextFieldValue(r.text, TextRange(r.cursor))
        notice = "Kept “${r.reverted?.original}”. Muse will not change it again."
        dirty = true
    }

    fun pickSuggestion(word: String) {
        val engine = container.engine.value ?: return
        val r = synchronized(container.personal) { engine.applySuggestion(value.text, value.selection.start, strip, word) }
        value = TextFieldValue(r.text, TextRange(r.cursor))
        dirty = true
    }

    fun setType(type: TextType, variant: String?) {
        val d = doc ?: return
        doc = d.copy(type = type.name, variant = variant ?: type.variants.firstOrNull())
        dirty = true
        viewModelScope.launch { save() }
    }

    fun setVariant(variant: String) {
        val d = doc ?: return
        doc = d.copy(variant = variant)
        dirty = true
        viewModelScope.launch { save() }
    }

    suspend fun save() {
        val d = doc ?: return
        if (!dirty) return
        dirty = false
        val updated = d.copy(title = title, body = value.text, updatedAt = System.currentTimeMillis())
        doc = updated
        container.documents.save(updated)
    }

    suspend fun delete() {
        aiJob?.cancel()
        dirty = false
        container.documents.delete(documentId)
    }

    // ---- AI ----

    fun run(action: AiAction) {
        val d = doc ?: return
        aiJob?.cancel()
        val sel = value.selection
        val text = value.text
        val selection = if (!sel.collapsed) text.substring(sel.min, sel.max) else null
        val cursor = if (sel.collapsed) sel.start else sel.max
        val settings = container.settings.settings.value
        val examples = if (settings.styleExamples) container.documents.styleExamples(d.textType, d.id) else emptyList()
        val request = Prompts.build(
            action = action,
            doc = d.copy(title = title),
            before = text.substring(0, cursor),
            after = text.substring(cursor),
            selection = selection,
            examples = examples,
            voiceNotes = settings.voiceNotes,
        )
        ai = AiState(action = action, anchor = sel)
        aiJob = viewModelScope.launch {
            container.claude.stream(request, settings.model).collect { event ->
                val s = ai ?: return@collect
                ai = when (event) {
                    is AiEvent.Delta -> s.copy(text = s.text + event.text)
                    is AiEvent.Done -> s.copy(running = false, refused = event.stopReason == ClaudeService.REFUSAL)
                    is AiEvent.Failed -> s.copy(running = false, error = event.message)
                }
            }
        }
    }

    fun dismissAi() {
        aiJob?.cancel()
        ai = null
    }

    /** Puts the AI's text where the action pointed: at the cursor, over the selection, or over the whole piece. */
    fun acceptAi(replaceAll: Boolean = false) {
        val s = ai ?: return
        val result = s.text.trim('\n')
        if (result.isEmpty()) { dismissAi(); return }
        when {
            s.action is AiAction.Titles -> {}
            s.action.replaces && (replaceAll || s.anchor.collapsed) -> setBody(result, TextRange(result.length))
            s.action.replaces -> replaceRange(s.anchor.min, s.anchor.max, result)
            else -> insertAt(s.anchor.start, result)
        }
        dismissAi()
    }

    fun acceptItem(item: String) {
        val s = ai ?: return
        when (s.action) {
            is AiAction.Titles -> { title = item; dirty = true }
            is AiAction.Rhymes -> insertAt(s.anchor.start, item, spaced = true)
            else -> insertLine(s.anchor.start, item)
        }
        if (s.action is AiAction.Titles) dismissAi()
    }

    private fun setBody(text: String, selection: TextRange) {
        container.engine.value?.clearPending()
        value = TextFieldValue(text, selection)
        dirty = true
    }

    private fun replaceRange(start: Int, end: Int, text: String) {
        val cur = value.text
        val s = start.coerceIn(0, cur.length)
        val e = end.coerceIn(s, cur.length)
        setBody(cur.replaceRange(s, e, text), TextRange(s + text.length))
    }

    private fun insertAt(index: Int, text: String, spaced: Boolean = false) {
        val cur = value.text
        val i = index.coerceIn(0, cur.length)
        var piece = text
        if (spaced) {
            if (i > 0 && !cur[i - 1].isWhitespace()) piece = " $piece"
            if (i < cur.length && !cur[i].isWhitespace()) piece = "$piece "
        }
        setBody(cur.replaceRange(i, i, piece), TextRange(i + piece.length))
    }

    /** Inserts a whole line: on its own line after the cursor's line. */
    private fun insertLine(index: Int, line: String) {
        val cur = value.text
        val i = index.coerceIn(0, cur.length)
        val atLineStart = i == 0 || cur[i - 1] == '\n'
        val lineEnd = cur.indexOf('\n', i).let { if (it < 0) cur.length else it }
        val insertion = if (atLineStart && (i == lineEnd)) line else "\n$line"
        val at = if (atLineStart && i == lineEnd) i else lineEnd
        setBody(cur.replaceRange(at, at, insertion), TextRange(at + insertion.length))
    }

    override fun onCleared() {
        aiJob?.cancel()
        if (dirty) {
            val d = doc ?: return
            val updated = d.copy(title = title, body = value.text, updatedAt = System.currentTimeMillis())
            container.scope.launch { container.documents.save(updated) }
        }
    }
}
