package com.erezlon.muse.ai

import com.anthropic.client.AnthropicClient
import com.anthropic.client.okhttp.AnthropicOkHttpClient
import com.anthropic.errors.AnthropicIoException
import com.anthropic.errors.AnthropicServiceException
import com.anthropic.errors.OverloadedException
import com.anthropic.errors.PermissionDeniedException
import com.anthropic.errors.RateLimitException
import com.anthropic.errors.UnauthorizedException
import com.anthropic.models.beta.messages.BetaFallbacksParam
import com.anthropic.models.beta.messages.BetaOutputConfig
import com.anthropic.models.beta.messages.BetaStopReason
import com.anthropic.models.beta.messages.MessageCreateParams
import com.erezlon.muse.data.AiModel
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.flowOn
import java.time.Duration

sealed class AiEvent {
    data class Delta(val text: String) : AiEvent()
    data class Done(val stopReason: String?) : AiEvent()
    data class Failed(val message: String) : AiEvent()
}

/**
 * Streams text from Claude through the official Anthropic Java SDK. Requests
 * opt into server-side refusal fallbacks, so a safety decline on the chosen
 * model is retried by Anthropic on another one inside the same call.
 */
class ClaudeService(private val apiKey: () -> String?) {
    @Volatile private var client: AnthropicClient? = null
    @Volatile private var clientKey: String? = null

    private fun client(): AnthropicClient? {
        val key = apiKey()?.takeIf { it.isNotBlank() } ?: return null
        client?.let { if (clientKey == key) return it }
        synchronized(this) {
            client?.let { if (clientKey == key) return it }
            client?.close()
            val c = AnthropicOkHttpClient.builder()
                .apiKey(key)
                .timeout(Duration.ofSeconds(120))
                .maxRetries(2)
                .build()
            client = c
            clientKey = key
            return c
        }
    }

    fun stream(request: AiRequest, model: AiModel): Flow<AiEvent> = flow {
        val c = client()
        if (c == null) {
            emit(AiEvent.Failed("Add your Anthropic API key in Settings first."))
            return@flow
        }
        val params = MessageCreateParams.builder()
            .model(model.id)
            .maxTokens(8000L)
            .system(request.system)
            .addUserMessage(request.user)
            .outputConfig(BetaOutputConfig.builder().effort(if (request.quick) BetaOutputConfig.Effort.LOW else BetaOutputConfig.Effort.MEDIUM).build())
            .addBeta("server-side-fallback-2026-07-01")
            .fallbacks(BetaFallbacksParam.ofDefault())
            .build()
        try {
            var stopReason: String? = null
            c.beta().messages().createStreaming(params).use { response ->
                val iterator = response.stream().iterator()
                while (iterator.hasNext()) {
                    val event = iterator.next()
                    val delta = event.contentBlockDelta().orElse(null)
                    if (delta != null) {
                        val text = delta.delta().text().orElse(null)?.text()
                        if (!text.isNullOrEmpty()) emit(AiEvent.Delta(text))
                    }
                    val messageDelta = event.messageDelta().orElse(null)
                    if (messageDelta != null) {
                        messageDelta.delta().stopReason().orElse(null)?.let { stopReason = it.asString() }
                    }
                }
            }
            emit(AiEvent.Done(stopReason))
        } catch (e: UnauthorizedException) {
            emit(AiEvent.Failed("The API key was not accepted. Check it in Settings."))
        } catch (e: PermissionDeniedException) {
            emit(AiEvent.Failed("This API key is not allowed to use ${model.label}."))
        } catch (e: RateLimitException) {
            emit(AiEvent.Failed("Rate limited. Wait a moment and try again."))
        } catch (e: OverloadedException) {
            emit(AiEvent.Failed("Claude is busy right now. Try again in a moment."))
        } catch (e: AnthropicServiceException) {
            emit(AiEvent.Failed("Claude returned an error (${e.statusCode()}): ${e.message ?: "unknown"}"))
        } catch (e: AnthropicIoException) {
            emit(AiEvent.Failed("No connection. Check the network and try again."))
        }
    }.flowOn(Dispatchers.IO)

    companion object {
        val REFUSAL: String = BetaStopReason.REFUSAL.asString()
    }
}
