package com.haru.agent

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.RecognizerIntent
import android.text.InputType
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.EditorInfo
import android.widget.Button
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/**
 * 앱을 열면 바로 나오는 채팅 화면. 여기서 말하거나 입력하면
 * 비서가 폰을 조종하는 과정과 결과가 채팅으로 보입니다.
 */
class ChatActivity : Activity(), Agent.Listener {

    private lateinit var chat: LinearLayout
    private lateinit var scroll: ScrollView
    private lateinit var input: EditText
    private lateinit var micBtn: Button
    private lateinit var sendBtn: Button
    private lateinit var setupCard: LinearLayout

    private var statusBubble: TextView? = null // 지금 진행 중인 비서 작업 표시
    private val ui = Handler(Looper.getMainLooper())

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildUi()
        if (chat.childCount == 0 && Setup.ready(this)) {
            addBubble("안녕하세요. 하고 싶은 일을 말씀하거나 입력하세요.\n예: \"유튜브에서 아이유 노래 틀어 줘\"", Who.BOT)
        }
    }

    override fun onResume() {
        super.onResume()
        AgentService.instance?.uiListener = this
        refreshSetup()
        if (AgentService.instance?.isBusy == true && statusBubble == null) {
            statusBubble = addBubble("🧠 작업 중…", Who.STATUS)
        }
    }

    override fun onPause() {
        super.onPause()
        if (AgentService.instance?.uiListener === this) AgentService.instance?.uiListener = null
    }

    // ───────── Agent.Listener (다른 스레드에서 올 수 있어 main으로) ─────────

    override fun onStatus(text: String) {
        ui.post {
            val b = statusBubble ?: addBubble(text, Who.STATUS).also { statusBubble = it }
            b.text = text
            scrollDown()
        }
    }

    override fun onFinished(reply: String) {
        ui.post {
            statusBubble?.let { chat.removeView(it) }
            statusBubble = null
            addBubble(reply, Who.BOT)
            setBusy(false)
            scrollDown()
        }
    }

    // ───────── UI ─────────

    private fun buildUi() {
        val rootCol = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL }

        // 상단 바
        val bar = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(12), dp(8), dp(12))
            setBackgroundColor(0xFF3D5AFE.toInt())
        }
        bar.addView(TextView(this).apply {
            text = "하루 비서"
            setTextColor(Color.WHITE)
            textSize = 19f
            setTypeface(typeface, Typeface.BOLD)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        bar.addView(TextView(this).apply {
            text = "⚙"
            setTextColor(Color.WHITE)
            textSize = 22f
            setPadding(dp(10), dp(4), dp(10), dp(4))
            setOnClickListener { startActivity(Intent(this@ChatActivity, MainActivity::class.java)) }
        })
        rootCol.addView(bar)

        // 설정 카드 (준비 안 됐을 때만 보임)
        setupCard = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(12))
            setBackgroundColor(0xFFFFF3CD.toInt())
            visibility = View.GONE
        }
        rootCol.addView(setupCard)

        // 채팅 영역
        scroll = ScrollView(this).apply { setBackgroundColor(0xFFF2F3F7.toInt()) }
        chat = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(10), dp(10), dp(10), dp(10))
        }
        scroll.addView(chat)
        rootCol.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        // 입력 줄
        val row = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(8), dp(6), dp(8), dp(8))
            setBackgroundColor(Color.WHITE)
        }
        input = EditText(this).apply {
            hint = "할 일을 입력하거나 🎤 를 누르세요"
            setSingleLine()
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_CAP_SENTENCES
            imeOptions = EditorInfo.IME_ACTION_SEND
            setOnEditorActionListener { _, id, _ ->
                if (id == EditorInfo.IME_ACTION_SEND) { submit(text.toString()); true } else false
            }
        }
        micBtn = Button(this).apply {
            text = "🎤"
            textSize = 18f
            setOnClickListener { startVoice() }
        }
        sendBtn = Button(this).apply {
            text = "전송"
            setOnClickListener { submit(input.text.toString()) }
        }
        row.addView(input, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        row.addView(micBtn)
        row.addView(sendBtn)
        rootCol.addView(row)

        setContentView(rootCol)
    }

    private fun refreshSetup() {
        val ready = Setup.ready(this)
        setupCard.removeAllViews()
        if (ready) {
            setupCard.visibility = View.GONE
            input.isEnabled = true
            return
        }
        input.isEnabled = false
        setupCard.visibility = View.VISIBLE

        fun card(t: String, bold: Boolean = false) = TextView(this).apply {
            text = t
            textSize = if (bold) 16f else 14f
            if (bold) setTypeface(typeface, Typeface.BOLD)
            setTextColor(0xFF4A3B00.toInt())
            setPadding(0, dp(4), 0, dp(4))
        }.also { setupCard.addView(it) }

        card("처음 한 번만 설정하면 돼요", bold = true)

        // 1) 동의
        if (!Setup.hasConsent(this)) {
            card("1. 화면 정보를 Claude로 보내 폰을 조작하는 데 동의가 필요해요.")
            Button(this).apply {
                text = "개인용으로 사용 — 동의하고 시작"
                setOnClickListener {
                    Prefs.setConsent(this@ChatActivity, true)
                    AgentService.instance?.refreshBubble()
                    refreshSetup()
                }
            }.also { setupCard.addView(it) }
            return
        }

        // 2) API 키
        if (!Setup.hasKey(this)) {
            card("2. Claude API 키를 한 번 붙여넣으세요. (본인 계정, Haiku 모델 사용)")
            val keyInput = EditText(this).apply {
                hint = "sk-ant-..."
                inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
            }
            setupCard.addView(keyInput)
            val rowb = LinearLayout(this)
            Button(this).apply {
                text = "키 저장"
                setOnClickListener {
                    val k = keyInput.text.toString().trim()
                    if (k.isBlank()) Toast.makeText(this@ChatActivity, "키를 붙여넣으세요", Toast.LENGTH_SHORT).show()
                    else { Prefs.setApiKey(this@ChatActivity, k); refreshSetup() }
                }
            }.also { rowb.addView(it) }
            Button(this).apply {
                text = "키 발급 페이지"
                setOnClickListener {
                    runCatching {
                        startActivity(Intent(Intent.ACTION_VIEW, android.net.Uri.parse("https://console.anthropic.com/settings/keys")))
                    }
                }
            }.also { rowb.addView(it) }
            setupCard.addView(rowb)
            return
        }

        // 3) 접근성
        card("3. 마지막! 접근성 서비스를 켜 주세요.")
        card("설정 → 접근성 → 설치된 앱 → 하루 비서 를 켜면 끝. ‘제한된 설정’이 뜨면 앱 정보에서 ⋮ → 제한된 설정 허용 후 다시 켜세요.")
        Button(this).apply {
            text = "접근성 설정 열기"
            setOnClickListener { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
        }.also { setupCard.addView(it) }
        Button(this).apply {
            text = "앱 정보 열기 (제한된 설정 허용용)"
            setOnClickListener {
                startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, android.net.Uri.parse("package:$packageName")))
            }
        }.also { setupCard.addView(it) }
    }

    private fun startVoice() {
        if (!Setup.ready(this)) { refreshSetup(); return }
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ko-KR")
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "하루 비서에게 말씀하세요")
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, REQ_SPEECH)
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "음성 입력을 쓸 수 없어요. 입력창에 적어 주세요.", Toast.LENGTH_LONG).show()
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION")
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_SPEECH && resultCode == RESULT_OK) {
            data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()?.let { submit(it) }
        }
    }

    private fun submit(text: String) {
        val cmd = text.trim()
        if (cmd.isEmpty()) return
        if (!Setup.ready(this)) { refreshSetup(); return }
        val svc = AgentService.instance
        if (svc == null) { refreshSetup(); return }
        if (svc.isBusy) {
            Toast.makeText(this, "지금 작업 중이에요. 끝나면 보내 주세요.", Toast.LENGTH_SHORT).show()
            return
        }
        input.setText("")
        addBubble(cmd, Who.USER)
        setBusy(true)
        statusBubble = addBubble("🧠 생각 중…", Who.STATUS)
        scrollDown()
        svc.runCommand(cmd)
    }

    private fun setBusy(busy: Boolean) {
        sendBtn.isEnabled = !busy
        micBtn.isEnabled = !busy
    }

    private enum class Who { USER, BOT, STATUS }

    private fun addBubble(text: String, who: Who): TextView {
        val tv = TextView(this).apply {
            this.text = text
            textSize = 15f
            setPadding(dp(12), dp(9), dp(12), dp(9))
        }
        val lp = LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT,
        ).apply {
            setMargins(dp(6), dp(4), dp(6), dp(4))
            gravity = if (who == Who.USER) Gravity.END else Gravity.START
        }
        tv.maxWidth = (resources.displayMetrics.widthPixels * 0.82).toInt()
        val bg = GradientDrawable().apply { cornerRadius = dp(16).toFloat() }
        when (who) {
            Who.USER -> { bg.setColor(0xFF3D5AFE.toInt()); tv.setTextColor(Color.WHITE) }
            Who.BOT -> { bg.setColor(Color.WHITE); tv.setTextColor(0xFF1A1A1A.toInt()) }
            Who.STATUS -> { bg.setColor(0xFFE4E7EF.toInt()); tv.setTextColor(0xFF555555.toInt()); tv.textSize = 13f }
        }
        tv.background = bg
        chat.addView(tv, lp)
        scrollDown()
        return tv
    }

    private fun scrollDown() {
        scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
    }

    companion object {
        private const val REQ_SPEECH = 2001
    }
}
