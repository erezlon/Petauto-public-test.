package com.erezlon.muse.data

import kotlinx.serialization.Serializable

@Serializable
data class Document(
    val id: String,
    val title: String = "",
    val type: String = TextType.NOTE.name,
    val variant: String? = null,
    val body: String = "",
    val createdAt: Long,
    val updatedAt: Long,
) {
    val textType: TextType get() = TextType.of(type)

    /** The title, or the first line of the body when there is none. */
    val displayTitle: String
        get() = title.trim().ifEmpty {
            body.lineSequence().map { it.trim() }.firstOrNull { it.isNotEmpty() }?.take(60) ?: "Untitled"
        }

    val wordCount: Int get() = body.split(Regex("\\s+")).count { it.isNotBlank() }
}
