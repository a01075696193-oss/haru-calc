package com.haru.agent

import android.accessibilityservice.AccessibilityService
import android.content.Intent
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.view.accessibility.AccessibilityEvent
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * 폰 조종의 중심. 접근성 서비스로 켜 두면 화면을 읽고, 탭/입력/스크롤을 대신하고,
 * 떠 있는 mova 버튼과 (선택) 음성 답변을 관리합니다.
 */
class AgentService : AccessibilityService() {

    companion object {
        @Volatile
        var instance: AgentService? = null
            private set
    }

    val main = Handler(Looper.getMainLooper())
    lateinit var screen: ScreenController
        private set
    lateinit var agent: Agent
        private set
    private var overlay: Overlay? = null
    private var tts: TextToSpeech? = null
    private var ttsReady = false

    @Volatile
    var currentPackage: String = ""
        private set

    /** 채팅 화면이 열려 있을 때 진행 상황을 함께 받습니다 (없어도 동작). */
    @Volatile
    var uiListener: Agent.Listener? = null

    val isBusy: Boolean get() = ::agent.isInitialized && agent.running

    override fun onServiceConnected() {
        super.onServiceConnected()
        screen = ScreenController(this)
        agent = Agent(this)
        instance = this
        refreshBubble()
        tts = TextToSpeech(this) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            if (ttsReady) tts?.language = Locale.KOREAN
        }
        tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(utteranceId: String?) {}
            override fun onDone(utteranceId: String?) {
                if (utteranceId == "ask") main.post { openQuickChat() }
            }

            @Deprecated("Deprecated in Java")
            override fun onError(utteranceId: String?) {}
        })
        AgentLog.add("접근성 서비스 연결됨")
        if (!Prefs.consent(this)) {
            // 앱 안에서 안내·동의를 받기 전에는 아무것도 하지 않고 동의 화면을 띄움
            AgentLog.add("데이터 사용 동의 전 — 대기 중")
            startActivity(Intent(this, ChatActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    override fun onAccessibilityEvent(event: AccessibilityEvent?) {
        if (event?.eventType == AccessibilityEvent.TYPE_WINDOW_STATE_CHANGED) {
            val p = event.packageName?.toString() ?: return
            if (p != packageName) currentPackage = p
        }
    }

    override fun onInterrupt() {}

    override fun onUnbind(intent: Intent?): Boolean {
        cleanup()
        return super.onUnbind(intent)
    }

    override fun onDestroy() {
        cleanup()
        super.onDestroy()
    }

    private fun cleanup() {
        if (instance === this) instance = null
        overlay?.hide()
        overlay = null
        tts?.shutdown()
        tts = null
        if (::agent.isInitialized) agent.stop()
    }

    /** 설정에 맞춰 떠 있는 버튼을 보이거나 숨김 */
    fun refreshBubble() {
        if (Prefs.bubble(this) && Prefs.consent(this)) {
            if (overlay == null) overlay = Overlay(this).also { it.show() }
        } else {
            overlay?.hide()
            overlay = null
        }
    }

    fun setBubbleHidden(hidden: Boolean) {
        overlay?.setHidden(hidden)
    }

    fun setBubbleCaptureHidden(hidden: Boolean) {
        overlay?.setCaptureHidden(hidden)
    }

    fun setBubbleTouchable(touchable: Boolean) {
        overlay?.setTouchable(touchable)
    }

    /** 메인 스레드에서 실행하고 끝날 때까지 기다림 */
    fun onMain(block: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            block(); return
        }
        val latch = CountDownLatch(1)
        main.post {
            try {
                block()
            } finally {
                latch.countDown()
            }
        }
        latch.await(2, TimeUnit.SECONDS)
    }

    fun onBubbleTap() {
        if (agent.running) {
            agent.stop()
            tts?.stop()
            overlay?.setStatus("⏹ 멈추는 중…")
        } else {
            openQuickChat()
        }
    }

    /** 지금 화면 위에 빠른 채팅 창을 띄움 (접근성 서비스는 백그라운드에서도 화면을 띄울 수 있음) */
    fun openQuickChat() {
        if (agent.running || !Prefs.consent(this)) return
        tts?.stop()
        val i = Intent(this, ListenActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_NO_ANIMATION)
        startActivity(i)
    }

    fun runCommand(text: String) {
        if (agent.running) return
        tts?.stop()
        ChatStore.add(ChatStore.Who.USER, text)
        main.post {
            overlay?.setRunning(true)
            overlay?.setStatus("🗣 $text")
        }
        agent.start(text, object : Agent.Listener {
            override fun onStatus(text: String) {
                main.post {
                    overlay?.setStatus(text)
                    uiListener?.onStatus(text)
                }
            }

            override fun onFinished(reply: String) {
                ChatStore.add(ChatStore.Who.BOT, reply)
                main.post {
                    overlay?.setRunning(false)
                    overlay?.setStatus(reply, idle = true)
                    uiListener?.onFinished(reply)
                    speak(reply)
                }
            }
        })
    }

    private fun speak(text: String) {
        // 비서가 되물으면 빠른 채팅 창을 다시 띄움 (채팅 화면을 보고 있을 땐 그대로)
        val wantsAnswer = text.trim().endsWith("?") && Prefs.followUp(this) && uiListener == null
        if (!Prefs.speak(this) || !ttsReady || text.isBlank()) {
            if (wantsAnswer) openQuickChat()
            return
        }
        tts?.speak(text, TextToSpeech.QUEUE_FLUSH, null, if (wantsAnswer) "ask" else "say")
    }
}
