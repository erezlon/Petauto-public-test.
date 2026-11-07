package com.erezlon.muse.data

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import java.io.File
import java.util.UUID

/** Pieces of writing, one JSON file each in the app's private storage. */
class DocumentStore(private val dir: File, private val scope: CoroutineScope) {
    private val json = Json { ignoreUnknownKeys = true; prettyPrint = false }
    private val _documents = MutableStateFlow<List<Document>>(emptyList())
    val documents: StateFlow<List<Document>> = _documents
    private val _loaded = MutableStateFlow(false)
    val loaded: StateFlow<Boolean> = _loaded
    private val lock = Mutex()

    init {
        scope.launch(Dispatchers.IO) {
            dir.mkdirs()
            val docs = dir.listFiles { f -> f.name.endsWith(".json") }
                ?.mapNotNull { f -> runCatching { json.decodeFromString(Document.serializer(), f.readText()) }.getOrNull() }
                ?: emptyList()
            _documents.value = docs.sortedByDescending { it.updatedAt }
            _loaded.value = true
        }
    }

    fun get(id: String): Document? = _documents.value.firstOrNull { it.id == id }

    suspend fun create(type: TextType, body: String = "", title: String = "", variant: String? = null): Document {
        val now = System.currentTimeMillis()
        val doc = Document(
            id = UUID.randomUUID().toString(),
            title = title,
            type = type.name,
            variant = variant ?: type.variants.firstOrNull(),
            body = body,
            createdAt = now,
            updatedAt = now,
        )
        save(doc)
        return doc
    }

    suspend fun save(doc: Document) {
        lock.withLock {
            _documents.value = (_documents.value.filter { it.id != doc.id } + doc).sortedByDescending { it.updatedAt }
            withContext(Dispatchers.IO) {
                dir.mkdirs()
                File(dir, "${doc.id}.json").writeText(json.encodeToString(Document.serializer(), doc))
            }
        }
    }

    suspend fun delete(id: String) {
        lock.withLock {
            _documents.value = _documents.value.filter { it.id != id }
            withContext(Dispatchers.IO) { File(dir, "$id.json").delete() }
        }
    }

    /** Recent finished-looking pieces of one type, for the AI to learn the user's voice from. */
    fun styleExamples(type: TextType, excludeId: String, limit: Int = 3, maxChars: Int = 1200): List<String> =
        _documents.value
            .filter { it.type == type.name && it.id != excludeId && it.body.trim().length >= 80 }
            .take(limit)
            .map { it.body.trim().take(maxChars) }
}
