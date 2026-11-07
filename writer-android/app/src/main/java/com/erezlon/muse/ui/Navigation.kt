package com.erezlon.muse.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.rememberCoroutineScope
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import com.erezlon.muse.AppContainer
import com.erezlon.muse.data.TextType
import kotlinx.coroutines.launch

object Routes {
    const val LIBRARY = "library"
    const val EDITOR = "editor/{id}"
    const val SETTINGS = "settings"
    const val DICTIONARY = "dictionary"
    fun editor(id: String) = "editor/$id"
}

@Composable
fun MuseNavHost(container: AppContainer, sharedText: String?, onSharedTextConsumed: () -> Unit) {
    val nav = rememberNavController()
    val scope = rememberCoroutineScope()

    LaunchedEffect(sharedText) {
        val text = sharedText ?: return@LaunchedEffect
        onSharedTextConsumed()
        val doc = container.documents.create(TextType.NOTE, body = text)
        nav.navigate(Routes.editor(doc.id))
    }

    NavHost(navController = nav, startDestination = Routes.LIBRARY) {
        composable(Routes.LIBRARY) {
            LibraryScreen(
                container = container,
                onOpen = { id -> nav.navigate(Routes.editor(id)) },
                onCreate = { type, variant ->
                    scope.launch {
                        val doc = container.documents.create(type, variant = variant)
                        nav.navigate(Routes.editor(doc.id))
                    }
                },
                onSettings = { nav.navigate(Routes.SETTINGS) },
            )
        }
        composable(Routes.EDITOR, arguments = listOf(navArgument("id") { type = NavType.StringType })) { entry ->
            val id = entry.arguments?.getString("id") ?: return@composable
            EditorScreen(
                container = container,
                documentId = id,
                onBack = { nav.popBackStack() },
                onSettings = { nav.navigate(Routes.SETTINGS) },
            )
        }
        composable(Routes.SETTINGS) {
            SettingsScreen(container = container, onBack = { nav.popBackStack() }, onDictionary = { nav.navigate(Routes.DICTIONARY) })
        }
        composable(Routes.DICTIONARY) {
            DictionaryScreen(container = container, onBack = { nav.popBackStack() })
        }
    }
}
