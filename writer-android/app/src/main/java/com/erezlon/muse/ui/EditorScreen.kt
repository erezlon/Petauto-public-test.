@file:OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)

package com.erezlon.muse.ui

import android.content.Intent
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.AutoAwesome
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.Undo
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.AssistChipDefaults
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SuggestionChip
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.viewmodel.compose.viewModel
import com.erezlon.muse.AppContainer
import com.erezlon.muse.ai.AiAction
import com.erezlon.muse.ai.Prompts
import com.erezlon.muse.ai.REWRITE_STYLES
import com.erezlon.muse.autocorrect.StripMode
import com.erezlon.muse.data.TextType
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

@Composable
fun EditorScreen(container: AppContainer, documentId: String, onBack: () -> Unit, onSettings: () -> Unit) {
    val vm: EditorViewModel = viewModel(key = documentId) { EditorViewModel(container, documentId) }
    val settings by container.settings.settings.collectAsState()
    val hasKey by container.settings.hasApiKey.collectAsState()
    val engine by container.engine.collectAsState()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val clipboard = LocalClipboardManager.current
    val doc = vm.doc

    var menu by remember { mutableStateOf(false) }
    var typeMenu by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }
    var askDialog by remember { mutableStateOf<AiAction?>(null) } // Draft or Ask, awaiting text
    var rewriteMenu by remember { mutableStateOf(false) }

    // Notices such as "teh" → "the" fade after a few seconds.
    LaunchedEffect(vm.notice) {
        if (vm.notice != null) {
            delay(4000)
            vm.clearNotice()
        }
    }

    fun requireKey(block: () -> Unit) { if (hasKey) block() else onSettings() }

    Scaffold(
        topBar = {
            TopAppBar(
                navigationIcon = { IconButton(onClick = { scope.launch { vm.save(); onBack() } }) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Back") } },
                title = {
                    BasicTextField(
                        value = vm.title,
                        onValueChange = vm::onTitleChange,
                        singleLine = true,
                        textStyle = MaterialTheme.typography.titleLarge.copy(color = LocalContentColor.current),
                        cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                        decorationBox = { inner ->
                            Box {
                                if (vm.title.isEmpty()) Text("Title", style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.outline)
                                inner()
                            }
                        },
                    )
                },
                actions = {
                    if (doc != null) {
                        Box {
                            AssistChip(
                                onClick = { typeMenu = true },
                                label = { Text(doc.variant?.let { "${doc.textType.label} · $it" } ?: doc.textType.label, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                            )
                            DropdownMenu(expanded = typeMenu, onDismissRequest = { typeMenu = false }) {
                                if (doc.textType.variants.isNotEmpty()) {
                                    doc.textType.variants.forEach { v ->
                                        DropdownMenuItem(text = { Text(if (v == doc.variant) "✓ $v" else "    $v") }, onClick = { vm.setVariant(v); typeMenu = false })
                                    }
                                    HorizontalDivider()
                                }
                                TextType.entries.forEach { t ->
                                    DropdownMenuItem(text = { Text(if (t == doc.textType) "✓ ${t.label}" else "    ${t.label}") }, onClick = { vm.setType(t, null); typeMenu = false })
                                }
                            }
                        }
                    }
                    Box {
                        IconButton(onClick = { menu = true }) { Icon(Icons.Outlined.MoreVert, contentDescription = "More") }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(text = { Text("Share") }, onClick = {
                                menu = false
                                val send = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_SUBJECT, vm.title)
                                    putExtra(Intent.EXTRA_TEXT, if (vm.title.isBlank()) vm.value.text else "${vm.title}\n\n${vm.value.text}")
                                }
                                context.startActivity(Intent.createChooser(send, "Share"))
                            })
                            DropdownMenuItem(text = { Text("Copy all") }, onClick = { menu = false; clipboard.setText(AnnotatedString(vm.value.text)) })
                            DropdownMenuItem(text = { Text("${vm.value.text.split(Regex("\\s+")).count { it.isNotBlank() }} words, ${vm.value.text.lines().size} lines") }, onClick = { menu = false })
                            HorizontalDivider()
                            DropdownMenuItem(text = { Text("Delete") }, onClick = { menu = false; confirmDelete = true })
                        }
                    }
                },
            )
        },
    ) { inner ->
        Column(Modifier.fillMaxSize().padding(inner).consumeWindowInsets(inner).imePadding()) {
            val editorStyle = TextStyle(
                fontFamily = if (settings.serifEditor) FontFamily.Serif else FontFamily.Default,
                fontSize = settings.editorTextSize.sp,
                lineHeight = (settings.editorTextSize * 1.5f).sp,
                color = MaterialTheme.colorScheme.onSurface,
            )
            BasicTextField(
                value = vm.value,
                onValueChange = vm::onValueChange,
                modifier = Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 8.dp),
                textStyle = editorStyle,
                cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                keyboardOptions = KeyboardOptions(
                    capitalization = KeyboardCapitalization.Sentences,
                    // Muse does its own correcting; the keyboard's would fight it.
                    autoCorrectEnabled = false,
                    imeAction = ImeAction.Default,
                ),
                decorationBox = { field ->
                    Box {
                        if (vm.value.text.isEmpty() && doc != null) {
                            Text(
                                placeholderFor(doc.textType),
                                style = editorStyle.copy(color = MaterialTheme.colorScheme.outline),
                            )
                        }
                        field()
                    }
                },
            )

            // AI actions for this kind of text.
            if (doc != null) {
                Row(
                    Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 12.dp, vertical = 4.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    val type = doc.textType
                    AiChip("Continue", primary = true) { requireKey { vm.run(AiAction.Continue) } }
                    if (type.hasLines) {
                        AiChip("Next line") { requireKey { vm.run(AiAction.NextLines) } }
                        AiChip("Rhymes") {
                            requireKey {
                                val w = Prompts.rhymeWord(vm.value.text, vm.value.selection.start)
                                if (w != null) vm.run(AiAction.Rhymes(w))
                            }
                        }
                    }
                    Box {
                        AiChip(if (vm.value.selection.collapsed) "Rewrite" else "Rewrite selection") { requireKey { rewriteMenu = true } }
                        DropdownMenu(expanded = rewriteMenu, onDismissRequest = { rewriteMenu = false }) {
                            REWRITE_STYLES.forEach { style ->
                                DropdownMenuItem(text = { Text(style.replaceFirstChar { it.uppercase() }) }, onClick = { rewriteMenu = false; vm.run(AiAction.Rewrite(style)) })
                            }
                        }
                    }
                    AiChip("Draft…") { requireKey { askDialog = AiAction.Draft("") } }
                    AiChip("Titles") { requireKey { vm.run(AiAction.Titles) } }
                    AiChip("Proofread") { requireKey { vm.run(AiAction.Proofread) } }
                    AiChip("Ask…") { requireKey { askDialog = AiAction.Ask("") } }
                }
            }

            // The suggestion strip, like a keyboard's, fed by the learning autocorrect.
            val strip = vm.strip
            val showStrip = settings.autocorrect.enabled && (strip.items.isNotEmpty() || strip.pending != null || vm.notice != null)
            AnimatedVisibility(visible = showStrip) {
                Row(
                    Modifier.fillMaxWidth().background(MaterialTheme.colorScheme.surfaceVariant).padding(horizontal = 8.dp, vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    if (strip.pending != null) {
                        AssistChip(
                            onClick = vm::undoCorrection,
                            label = { Text("Undo “${strip.pending.replacement}”") },
                            leadingIcon = { Icon(Icons.Outlined.Undo, contentDescription = null) },
                        )
                    } else if (vm.notice != null && strip.items.isEmpty()) {
                        Text(vm.notice!!, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(horizontal = 8.dp))
                    }
                    Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        strip.items.forEach { w ->
                            SuggestionChip(onClick = { vm.pickSuggestion(w) }, label = { Text(w) })
                        }
                    }
                    if (strip.mode == StripMode.PREDICT) {
                        Text("next", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.outline)
                    }
                }
            }
            if (engine == null && settings.autocorrect.enabled) {
                Text("Loading dictionary…", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.outline, modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp))
            }
        }
    }

    vm.ai?.let { state -> AiResultSheet(state, vm) }

    askDialog?.let { pending ->
        var text by remember { mutableStateOf("") }
        val isDraft = pending is AiAction.Draft
        AlertDialog(
            onDismissRequest = { askDialog = null },
            title = { Text(if (isDraft) "Draft from a brief" else "Ask Claude") },
            text = {
                Column {
                    Text(
                        if (isDraft) "Say what the piece should be about, for whom, and anything it must include. Claude writes a full ${doc?.textType?.label?.lowercase() ?: "piece"}; you edit from there."
                        else "An instruction for the whole piece, or for the selection if you have one.",
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(
                        value = text,
                        onValueChange = { text = it },
                        placeholder = { Text(if (isDraft) "A birthday poem for my sister Dana, who loves the sea and bad puns" else "Make the ending land harder") },
                        minLines = 3,
                    )
                }
            },
            confirmButton = {
                Button(onClick = {
                    askDialog = null
                    vm.run(if (isDraft) AiAction.Draft(text) else AiAction.Ask(text))
                }, enabled = text.isNotBlank()) { Text(if (isDraft) "Write it" else "Go") }
            },
            dismissButton = { TextButton(onClick = { askDialog = null }) { Text("Cancel") } },
        )
    }

    if (confirmDelete) {
        AlertDialog(
            onDismissRequest = { confirmDelete = false },
            title = { Text("Delete this piece?") },
            text = { Text("It cannot be brought back.") },
            confirmButton = { TextButton(onClick = { confirmDelete = false; scope.launch { vm.delete(); onBack() } }) { Text("Delete") } },
            dismissButton = { TextButton(onClick = { confirmDelete = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun AiChip(label: String, primary: Boolean = false, onClick: () -> Unit) {
    AssistChip(
        onClick = onClick,
        label = { Text(label) },
        leadingIcon = if (primary) ({ Icon(Icons.Outlined.AutoAwesome, contentDescription = null, tint = MaterialTheme.colorScheme.tertiary) }) else null,
        colors = if (primary) AssistChipDefaults.assistChipColors(containerColor = MaterialTheme.colorScheme.tertiaryContainer, labelColor = MaterialTheme.colorScheme.onTertiaryContainer) else AssistChipDefaults.assistChipColors(),
    )
}

@Composable
private fun AiResultSheet(state: AiState, vm: EditorViewModel) {
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val clipboard = LocalClipboardManager.current
    ModalBottomSheet(onDismissRequest = vm::dismissAi, sheetState = sheet) {
        Column(Modifier.padding(horizontal = 20.dp).padding(bottom = 24.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(Icons.Outlined.AutoAwesome, contentDescription = null, tint = MaterialTheme.colorScheme.tertiary)
                Spacer(Modifier.width(8.dp))
                Text(state.action.title, style = MaterialTheme.typography.titleLarge)
            }
            Spacer(Modifier.height(8.dp))
            if (state.running) LinearProgressIndicator(Modifier.fillMaxWidth())
            Spacer(Modifier.height(8.dp))
            when {
                state.error != null -> Text(state.error, color = MaterialTheme.colorScheme.error)
                state.refused && state.text.isBlank() -> Text("Claude declined this request.", color = MaterialTheme.colorScheme.error)
                state.action.list -> {
                    val items = state.items
                    if (items.isEmpty() && !state.running) Text("Nothing came back. Try again.", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Column(Modifier.verticalScroll(rememberScrollState()).weight(1f, fill = false), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        if (state.action is AiAction.Rhymes) {
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                items.forEach { SuggestionChip(onClick = { vm.acceptItem(it) }, label = { Text(it) }) }
                            }
                        } else {
                            items.forEach { item ->
                                Text(
                                    item,
                                    modifier = Modifier.fillMaxWidth().clickable { vm.acceptItem(item) }.padding(vertical = 10.dp, horizontal = 4.dp),
                                    style = MaterialTheme.typography.bodyLarge.copy(fontFamily = FontFamily.Serif),
                                )
                                HorizontalDivider()
                            }
                        }
                    }
                    Text(
                        when (state.action) {
                            is AiAction.Titles -> "Tap a title to use it."
                            is AiAction.Rhymes -> "Tap a word to put it at the cursor."
                            else -> "Tap a line to add it after the current one."
                        },
                        style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 8.dp),
                    )
                }
                else -> {
                    Text(
                        state.text.ifEmpty { if (state.running) "Thinking…" else "Nothing came back." },
                        modifier = Modifier.verticalScroll(rememberScrollState()).weight(1f, fill = false),
                        style = MaterialTheme.typography.bodyLarge.copy(fontFamily = FontFamily.Serif),
                    )
                }
            }
            Spacer(Modifier.height(16.dp))
            if (!state.action.list) {
                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val ready = !state.running && state.text.isNotBlank() && state.error == null
                    if (state.action.replaces) {
                        Button(onClick = { vm.acceptAi() }, enabled = ready) { Text(if (state.anchor.collapsed) "Replace piece" else "Replace selection") }
                        if (!state.anchor.collapsed) OutlinedButton(onClick = { vm.acceptAi(replaceAll = true) }, enabled = ready) { Text("Replace whole piece") }
                    } else {
                        Button(onClick = { vm.acceptAi() }, enabled = ready) { Text("Insert") }
                    }
                    OutlinedButton(onClick = { clipboard.setText(AnnotatedString(state.text)) }, enabled = ready) { Text("Copy") }
                    TextButton(onClick = { vm.run(state.action) }, enabled = !state.running) { Text("Again") }
                    TextButton(onClick = vm::dismissAi) { Text(if (state.running) "Stop" else "Close") }
                }
            } else {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TextButton(onClick = { vm.run(state.action) }, enabled = !state.running) { Text("More") }
                    TextButton(onClick = vm::dismissAi) { Text("Close") }
                }
            }
        }
    }
}

private fun placeholderFor(type: TextType): String = when (type) {
    TextType.POEM -> "Start with an image, a line, a feeling…\n\nTap Continue when you want a hand."
    TextType.LYRICS -> "A hook, a first line, a title…"
    TextType.STORY -> "Once…"
    TextType.LETTER -> "Dear…"
    TextType.EMAIL -> "Hi…"
    TextType.ESSAY -> "What do you want to say?"
    TextType.SPEECH -> "Good evening, everyone…"
    TextType.SOCIAL -> "Say it in a line."
    TextType.JOURNAL -> "Today…"
    TextType.NOTE -> "Write anything."
}
