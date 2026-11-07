@file:OptIn(ExperimentalMaterial3Api::class)

package com.erezlon.muse.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.erezlon.muse.AppContainer

/** Everything the autocorrect has learned, with a way to take any of it back. */
@Composable
fun DictionaryScreen(container: AppContainer, onBack: () -> Unit) {
    val personal = container.personal
    var tab by remember { mutableIntStateOf(0) }
    var version by remember { mutableIntStateOf(0) }
    var newWord by remember { mutableStateOf("") }
    var confirmClear by remember { mutableStateOf(false) }

    val words = remember(version) {
        synchronized(personal) {
            (personal.never.map { it to (personal.typedCount(it)) } + personal.words.filterKeys { it !in personal.never }.toList())
                .sortedWith(compareByDescending<Pair<String, Int>> { it.second }.thenBy { it.first })
        }
    }
    val corrections = remember(version) {
        synchronized(personal) { personal.corrections.flatMap { (typo, m) -> m.map { (fix, n) -> Triple(typo, fix, n) } }.sortedByDescending { it.third } }
    }
    val rejections = remember(version) {
        synchronized(personal) { personal.rejections.flatMap { (typo, m) -> m.map { (fix, n) -> Triple(typo, fix, n) } }.sortedByDescending { it.third } }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Learned") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Back") } },
                actions = { TextButton(onClick = { confirmClear = true }) { Text("Forget all") } },
            )
        },
    ) { inner ->
        Column(Modifier.fillMaxSize().padding(inner)) {
            TabRow(selectedTabIndex = tab) {
                Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text("Words (${words.size})") })
                Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text("Fixes (${corrections.size})") })
                Tab(selected = tab == 2, onClick = { tab = 2 }, text = { Text("Undone (${rejections.size})") })
            }
            when (tab) {
                0 -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    item {
                        Text("Words you type are added here; after two uses the autocorrect leaves them alone. Add names and slang by hand.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Row(Modifier.padding(vertical = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                            OutlinedTextField(value = newWord, onValueChange = { newWord = it }, modifier = Modifier.weight(1f), label = { Text("Add a word") }, singleLine = true)
                            Spacer(Modifier.width(8.dp))
                            Button(
                                onClick = { synchronized(personal) { personal.addWord(newWord.trim().lowercase()) }; newWord = ""; version++ },
                                enabled = newWord.isNotBlank(),
                            ) { Text("Add") }
                        }
                    }
                    items(words, key = { it.first }) { (w, n) ->
                        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                            Text(w, modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                            Text(
                                if (personal.isNever(w)) "kept" else "×$n",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            IconButton(onClick = { synchronized(personal) { personal.removeWord(w) }; version++ }) { Icon(Icons.Outlined.Close, contentDescription = "Remove") }
                        }
                    }
                }
                1 -> PairList(
                    "Corrections you kept. Tap × if one should stop happening.",
                    corrections,
                    onRemove = { typo -> synchronized(personal) { personal.forgetCorrection(typo) }; version++ },
                )
                else -> PairList(
                    "Corrections you undid; Muse will not make them again. Tap × to allow one again.",
                    rejections,
                    onRemove = { typo -> synchronized(personal) { personal.forgetCorrection(typo) }; version++ },
                )
            }
        }
    }

    if (confirmClear) {
        AlertDialog(
            onDismissRequest = { confirmClear = false },
            title = { Text("Forget everything?") },
            text = { Text("All learned words, word pairs and corrections will be removed. Your writing is not affected.") },
            confirmButton = { TextButton(onClick = { synchronized(personal) { personal.clear() }; version++; confirmClear = false }) { Text("Forget all") } },
            dismissButton = { TextButton(onClick = { confirmClear = false }) { Text("Cancel") } },
        )
    }
}

@Composable
private fun PairList(intro: String, rows: List<Triple<String, String, Int>>, onRemove: (String) -> Unit) {
    LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
        item {
            Text(intro, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(8.dp))
        }
        if (rows.isEmpty()) item { Text("Nothing yet.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
        items(rows, key = { it.first + "→" + it.second }) { (typo, fix, n) ->
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Text("$typo → $fix", modifier = Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge)
                Text("×$n", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                IconButton(onClick = { onRemove(typo) }) { Icon(Icons.Outlined.Close, contentDescription = "Remove") }
            }
        }
    }
}
