@file:OptIn(ExperimentalMaterial3Api::class)

package com.erezlon.muse.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.Visibility
import androidx.compose.material.icons.outlined.VisibilityOff
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import com.erezlon.muse.AppContainer
import com.erezlon.muse.autocorrect.Aggressiveness
import com.erezlon.muse.data.AiModel

@Composable
fun SettingsScreen(container: AppContainer, onBack: () -> Unit, onDictionary: () -> Unit) {
    val store = container.settings
    val settings by store.settings.collectAsState()
    val hasKey by store.hasApiKey.collectAsState()
    var keyInput by remember { mutableStateOf("") }
    var showKey by remember { mutableStateOf(false) }
    var voice by remember(settings.voiceNotes) { mutableStateOf(settings.voiceNotes) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Settings") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Back") } },
            )
        },
    ) { inner ->
        Column(Modifier.fillMaxSize().padding(inner).verticalScroll(rememberScrollState()).padding(horizontal = 20.dp, vertical = 8.dp)) {
            SectionTitle("AI")
            Text(
                if (hasKey) "An API key is saved on this phone. Paste a new one to replace it." else "Muse talks to Claude directly with your own Anthropic API key (console.anthropic.com). It is stored encrypted on this phone and sent only to api.anthropic.com.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = keyInput,
                onValueChange = { keyInput = it },
                modifier = Modifier.fillMaxWidth(),
                label = { Text(if (hasKey) "New API key" else "Anthropic API key") },
                placeholder = { Text("sk-ant-…") },
                singleLine = true,
                visualTransformation = if (showKey) VisualTransformation.None else PasswordVisualTransformation(),
                trailingIcon = {
                    IconButton(onClick = { showKey = !showKey }) {
                        Icon(if (showKey) Icons.Outlined.VisibilityOff else Icons.Outlined.Visibility, contentDescription = if (showKey) "Hide" else "Show")
                    }
                },
            )
            Row(Modifier.padding(top = 8.dp)) {
                Button(onClick = { store.setApiKey(keyInput); keyInput = "" }, enabled = keyInput.isNotBlank()) { Text("Save key") }
                if (hasKey) {
                    Spacer(Modifier.width(8.dp))
                    TextButton(onClick = { store.setApiKey(null) }) { Text("Remove key") }
                }
            }
            Spacer(Modifier.height(16.dp))
            Text("Model", style = MaterialTheme.typography.titleMedium)
            AiModel.entries.forEach { m ->
                Row(
                    Modifier.fillMaxWidth().clickable { store.update { it.copy(model = m) } }.padding(vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = settings.model == m, onClick = { store.update { it.copy(model = m) } })
                    Column {
                        Text(m.label)
                        Text(m.note, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
            Spacer(Modifier.height(8.dp))
            SwitchRow(
                "Learn my voice from past pieces",
                "Sends up to three of your recent pieces of the same kind with each request, so Claude writes like you.",
                settings.styleExamples,
            ) { v -> store.update { it.copy(styleExamples = v) } }
            Spacer(Modifier.height(8.dp))
            OutlinedTextField(
                value = voice,
                onValueChange = { voice = it },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("About your writing (optional)") },
                placeholder = { Text("e.g. I like short lines, no rhymes, plain words, a little dark humour.") },
                minLines = 2,
            )
            if (voice != settings.voiceNotes) {
                TextButton(onClick = { store.update { it.copy(voiceNotes = voice) } }) { Text("Save notes") }
            }

            HorizontalDivider(Modifier.padding(vertical = 20.dp))
            SectionTitle("Autocorrect")
            SwitchRow("Autocorrect", "Suggestions above the keyboard, and the learning that goes with them.", settings.autocorrect.enabled) { v ->
                store.update { it.copy(autocorrect = it.autocorrect.copy(enabled = v)) }
            }
            SwitchRow("Fix words as I type", "Replace a misspelt word when you type a space. One backspace puts it back, and Muse remembers.", settings.autocorrect.autoApply, enabled = settings.autocorrect.enabled) { v ->
                store.update { it.copy(autocorrect = it.autocorrect.copy(autoApply = v)) }
            }
            SwitchRow("Learn from my typing", "Remember the words you use, the words that follow them, and the corrections you keep or undo.", settings.autocorrect.learn, enabled = settings.autocorrect.enabled) { v ->
                store.update { it.copy(autocorrect = it.autocorrect.copy(learn = v)) }
            }
            Spacer(Modifier.height(8.dp))
            Text("How eager", style = MaterialTheme.typography.titleMedium)
            Spacer(Modifier.height(6.dp))
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth()) {
                val levels = Aggressiveness.entries
                levels.forEachIndexed { i, level ->
                    SegmentedButton(
                        selected = settings.autocorrect.aggressiveness == level,
                        onClick = { store.update { it.copy(autocorrect = it.autocorrect.copy(aggressiveness = level)) } },
                        shape = SegmentedButtonDefaults.itemShape(index = i, count = levels.size),
                        enabled = settings.autocorrect.enabled,
                    ) { Text(level.name.lowercase().replaceFirstChar { it.uppercase() }) }
                }
            }
            Text(
                when (settings.autocorrect.aggressiveness) {
                    Aggressiveness.CONSERVATIVE -> "Only clear slips of one key. Best for names, slang and invented words."
                    Aggressiveness.BALANCED -> "Common typos are fixed; unusual words are left alone until Muse knows them."
                    Aggressiveness.EAGER -> "Fixes more, including two-letter mistakes. Undo teaches it quickly."
                },
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 6.dp),
            )
            Spacer(Modifier.height(8.dp))
            TextButton(onClick = onDictionary) { Text("Words and corrections Muse has learned") }

            HorizontalDivider(Modifier.padding(vertical = 20.dp))
            SectionTitle("Editor")
            SwitchRow("Serif text", "A book-like typeface in the editor.", settings.serifEditor) { v -> store.update { it.copy(serifEditor = v) } }
            Text("Text size: ${settings.editorTextSize}", style = MaterialTheme.typography.titleMedium)
            Slider(
                value = settings.editorTextSize.toFloat(),
                onValueChange = { v -> store.update { it.copy(editorTextSize = v.toInt()) } },
                valueRange = 14f..28f,
                steps = 13,
            )
            Spacer(Modifier.height(24.dp))
            Text("Muse 1.0. Your writing and everything the autocorrect learns stay on this phone. AI requests go to Anthropic with the text of the piece you are working on.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Spacer(Modifier.height(32.dp))
        }
    }
}

@Composable
fun SectionTitle(text: String) {
    Text(text, style = MaterialTheme.typography.titleLarge, modifier = Modifier.padding(top = 8.dp, bottom = 8.dp))
}

@Composable
fun SwitchRow(title: String, subtitle: String, checked: Boolean, enabled: Boolean = true, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth().clickable(enabled = enabled) { onChange(!checked) }.padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.titleMedium)
            Text(subtitle, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        Spacer(Modifier.width(12.dp))
        Switch(checked = checked, onCheckedChange = onChange, enabled = enabled)
    }
}
