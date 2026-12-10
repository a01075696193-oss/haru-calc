package com.haru.agent

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.speech.RecognizerIntent
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/**
 * 앱을 열면 바로 나오는 채팅 화면 (Claude/ChatGPT 앱처럼 단순하게).
 * 입력하면(🎤로 말해도 됨) 비서가 폰을 조종하고, 결과가 여기 대화로 남습니다.
 */
class ChatActivity : Activity(), Agent.Listener {

    private lateinit var root: LinearLayout
    private lateinit var setupBox: LinearLayout
    private lateinit var scroll: ScrollView
    private lateinit var list: LinearLayout
    private lateinit var input: EditText
    private lateinit var micBtn: ImageButton
    private lateinit var sendBtn: ImageButton
    private lateinit var sendBg: GradientDrawable

    private var statusRow: LinearLayout? = null
    private var statusText: TextView? = null

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        buildUi()
        fitSystemBars(root)
    }

    override fun onResume() {
        super.onResume()
        AgentService.instance?.uiListener = this
        AgentService.instance?.setBubbleHidden(true) // 채팅 화면에선 떠 있는 버튼 숨김
        refreshSetup()
        render()
    }

    override fun onPause() {
        super.onPause()
        val svc = AgentService.instance
        if (svc?.uiListener === this) svc.uiListener = null
        svc?.setBubbleHidden(false)
    }

    // ─────────────── Agent.Listener (main 스레드로 옴) ───────────────

    override fun onStatus(text: String) {
        runOnUiThread {
            if (statusRow == null) render() else statusText?.text = text
            statusText?.text = text
            updateSendButton()
        }
    }

    override fun onFinished(reply: String) {
        runOnUiThread { render() }
    }

    // ─────────────── 화면 구성 ───────────────

    private fun buildUi() {
        root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Mova.BG)
        }

        // 헤더
        val header = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(18), dp(6), dp(6), dp(6))
            minimumHeight = dp(56)
        }
        header.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_mova_word)
            imageTintList = ColorStateList.valueOf(INK)
            adjustViewBounds = true
            contentDescription = "mova"
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(21)))
        header.addView(TextView(this).apply {
            text = " ai"
            textSize = 17f
            setTextColor(MUTED)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        header.addView(iconButton(R.drawable.ic_add, "새 대화") {
            ChatStore.clear()
            AgentService.instance?.agent?.reset()
            render()
        })
        header.addView(iconButton(R.drawable.ic_settings, "설정") {
            startActivity(Intent(this, MainActivity::class.java))
        })
        root.addView(header)
        root.addView(View(this).apply { setBackgroundColor(LINE) }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 1))

        // 처음 설정 안내
        setupBox = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(18), dp(16), dp(18), dp(16))
            background = rounded(SOFT, dp(18))
            visibility = View.GONE
        }
        root.addView(setupBox, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            setMargins(dp(14), dp(12), dp(14), 0)
        })

        // 대화
        scroll = ScrollView(this).apply { isFillViewport = true }
        list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(12), dp(16), dp(12))
        }
        scroll.addView(list)
        root.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))

        // 입력창 (둥근 박스 안에 글자 + 마이크 + 보내기)
        val composer = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(6), dp(6), dp(6))
            background = rounded(Mova.CARD, dp(26)).apply { setStroke(dp(1), LINE) }
        }
        input = EditText(this).apply {
            hint = "mova에게 일 시키기"
            setHintTextColor(MUTED)
            setTextColor(INK)
            textSize = 16f
            background = null
            maxLines = 5
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
            setPadding(0, dp(8), 0, dp(8))
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: Editable?) = updateSendButton()
            })
        }
        micBtn = iconButton(R.drawable.ic_mic, "음성으로 말하기") { startVoice() }
        sendBg = GradientDrawable().apply { shape = GradientDrawable.OVAL }
        sendBtn = ImageButton(this).apply {
            setImageResource(R.drawable.ic_send)
            imageTintList = ColorStateList.valueOf(Mova.BG)
            background = sendBg
            contentDescription = "보내기"
            setOnClickListener { onSendOrStop() }
        }
        composer.addView(input, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        composer.addView(micBtn, LinearLayout.LayoutParams(dp(44), dp(44)))
        composer.addView(sendBtn, LinearLayout.LayoutParams(dp(40), dp(40)).apply { marginStart = dp(2) })

        val composerWrap = FrameLayout(this).apply { setPadding(dp(12), dp(6), dp(12), dp(10)) }
        composerWrap.addView(composer)
        root.addView(composerWrap)

        setContentView(root)
        updateSendButton()
    }

    private fun iconButton(icon: Int, desc: String, onClick: () -> Unit) = ImageButton(this).apply {
        setImageResource(icon)
        imageTintList = ColorStateList.valueOf(INK)
        background = null
        contentDescription = desc
        setPadding(dp(10), dp(10), dp(10), dp(10))
        setOnClickListener { onClick() }
    }

    private fun rounded(color: Int, radius: Int) = GradientDrawable().apply {
        setColor(color)
        cornerRadius = radius.toFloat()
    }

    // ─────────────── 대화 그리기 ───────────────

    private fun render() {
        list.removeAllViews()
        statusRow = null
        statusText = null
        val msgs = ChatStore.all()
        val busy = AgentService.instance?.isBusy == true

        if (msgs.isEmpty() && !busy) {
            renderEmpty()
        } else {
            for (m in msgs) addMessage(m)
            if (busy) addStatus("작업 중…")
        }
        updateSendButton()
        scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
    }

    private fun renderEmpty() {
        val box = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER
        }
        box.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_mova_mark)
            imageTintList = ColorStateList.valueOf(INK)
        }, LinearLayout.LayoutParams(dp(64), dp(40)).apply { gravity = Gravity.CENTER_HORIZONTAL; bottomMargin = dp(18) })
        box.addView(TextView(this).apply {
            text = "무엇을 도와드릴까요?"
            textSize = 26f
            setTypeface(Typeface.DEFAULT, Typeface.BOLD)
            setTextColor(INK)
            gravity = Gravity.CENTER
        })
        box.addView(TextView(this).apply {
            text = "적어 보내면 mova가 폰을 직접 조작해서 해 드려요."
            textSize = 15f
            setTextColor(MUTED)
            gravity = Gravity.CENTER
            setPadding(0, dp(8), 0, dp(24))
        })
        if (Setup.ready(this)) {
            for (s in SUGGESTIONS) {
                box.addView(TextView(this).apply {
                    text = s
                    textSize = 15f
                    setTextColor(INK)
                    setPadding(dp(16), dp(12), dp(16), dp(12))
                    background = rounded(Mova.CARD, dp(14)).apply { setStroke(dp(1), LINE) }
                    setOnClickListener { submit(s) }
                }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    setMargins(0, dp(5), 0, dp(5))
                })
            }
        }
        if (Setup.hasKey(this)) {
            box.addView(TextView(this).apply {
                text = Usage.summary(this@ChatActivity) + " (추정)"
                textSize = 12f
                setTextColor(MUTED)
                gravity = Gravity.CENTER
                setPadding(0, dp(18), 0, 0)
                setOnClickListener { startActivity(Intent(this@ChatActivity, MainActivity::class.java)) }
            })
        }
        list.addView(box, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT))
        (list.layoutParams as? FrameLayout.LayoutParams)?.gravity = Gravity.CENTER
        list.gravity = Gravity.CENTER_VERTICAL
    }

    private fun addMessage(m: ChatStore.Msg) {
        list.gravity = Gravity.TOP
        val tv = TextView(this).apply {
            text = m.text
            textSize = 16f
            setTextColor(INK)
            setLineSpacing(0f, 1.25f)
            setTextIsSelectable(true)
        }
        if (m.who == ChatStore.Who.USER) {
            tv.setPadding(dp(16), dp(10), dp(16), dp(10))
            tv.background = rounded(SOFT, dp(20))
            tv.maxWidth = (resources.displayMetrics.widthPixels * 0.78).toInt()
            list.addView(tv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                gravity = Gravity.END
                setMargins(dp(40), dp(10), 0, dp(6))
            })
        } else {
            tv.setPadding(dp(2), dp(4), dp(8), dp(4))
            list.addView(tv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                setMargins(0, dp(6), 0, dp(10))
            })
        }
    }

    private fun addStatus(text: String) {
        list.gravity = Gravity.TOP
        val row = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(2), dp(6), 0, dp(6))
        }
        row.addView(ProgressBar(this).apply {
            isIndeterminate = true
            indeterminateTintList = ColorStateList.valueOf(MUTED)
        }, LinearLayout.LayoutParams(dp(16), dp(16)))
        val t = TextView(this).apply {
            this.text = text
            textSize = 14f
            setTextColor(MUTED)
            setPadding(dp(10), 0, 0, 0)
        }
        row.addView(t)
        list.addView(row)
        statusRow = row
        statusText = t
    }

    // ─────────────── 처음 설정 ───────────────

    private fun refreshSetup() {
        setupBox.removeAllViews()
        val ready = Setup.ready(this)
        setupBox.visibility = if (ready) View.GONE else View.VISIBLE
        input.isEnabled = ready
        micBtn.isEnabled = ready
        if (ready) return

        fun title(t: String) = setupBox.addView(TextView(this).apply {
            text = t
            textSize = 16f
            setTypeface(Typeface.DEFAULT, Typeface.BOLD)
            setTextColor(INK)
        })
        fun body(t: String) = setupBox.addView(TextView(this).apply {
            text = t
            textSize = 14f
            setTextColor(MUTED)
            setLineSpacing(0f, 1.2f)
            setPadding(0, dp(6), 0, dp(10))
        })
        fun primary(t: String, onClick: () -> Unit) = setupBox.addView(Button(this).apply {
            text = t
            isAllCaps = false
            setTextColor(Mova.BG)
            textSize = 15f
            background = rounded(INK, dp(12))
            stateListAnimator = null
            setOnClickListener { onClick() }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(46)).apply { topMargin = dp(4) })
        fun secondary(t: String, onClick: () -> Unit) = setupBox.addView(Button(this).apply {
            text = t
            isAllCaps = false
            setTextColor(INK)
            textSize = 14f
            background = rounded(Mova.CARD, dp(12)).apply { setStroke(dp(1), LINE) }
            stateListAnimator = null
            setOnClickListener { onClick() }
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(44)).apply { topMargin = dp(8) })

        when {
            !Setup.hasConsent(this) -> {
                title("시작하기 (1/3)")
                body("mova는 명령을 실행하는 동안 화면의 글자와 화면 이미지를 Claude로 보내고, 탭·입력으로 폰을 대신 조작해요.")
                primary("동의하고 계속") {
                    Prefs.setConsent(this, true)
                    AgentService.instance?.refreshBubble()
                    refreshSetup(); render()
                }
            }
            !Setup.hasKey(this) -> {
                title("API 키 넣기 (2/3)")
                body("console.anthropic.com 에서 만든 sk-ant- 로 시작하는 키를 붙여넣으세요.")
                val key = EditText(this).apply {
                    hint = "sk-ant-..."
                    textSize = 15f
                    inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
                    background = rounded(Mova.CARD, dp(12)).apply { setStroke(dp(1), LINE) }
                    setPadding(dp(14), dp(12), dp(14), dp(12))
                }
                setupBox.addView(key, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply { bottomMargin = dp(6) })
                primary("저장") {
                    val k = key.text.toString().trim()
                    if (!k.startsWith("sk-ant-")) {
                        Toast.makeText(this, "sk-ant- 로 시작하는 키를 붙여넣으세요", Toast.LENGTH_SHORT).show()
                    } else {
                        Prefs.setApiKey(this, k); refreshSetup(); render()
                    }
                }
                secondary("키 만들러 가기") {
                    runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://console.anthropic.com/settings/keys"))) }
                }
            }
            else -> {
                title("접근성 켜기 (3/3)")
                body("접근성 → 설치된 앱 → mova ai → 켜기.\n‘제한된 설정’이 뜨면: 앱 정보 → 오른쪽 위 ⋮ → 제한된 설정 허용 후 다시 켜기.")
                primary("접근성 설정 열기") { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
                secondary("앱 정보 열기") {
                    startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
                }
            }
        }
    }

    // ─────────────── 보내기 / 음성 ───────────────

    private fun updateSendButton() {
        val busy = AgentService.instance?.isBusy == true
        val hasText = input.text.isNotBlank()
        if (busy) {
            sendBtn.setImageResource(R.drawable.ic_stop)
            sendBg.setColor(INK)
            sendBtn.isEnabled = true
        } else {
            sendBtn.setImageResource(R.drawable.ic_send)
            sendBg.setColor(if (hasText) INK else Mova.DISABLED)
            sendBtn.isEnabled = hasText
        }
    }

    private fun onSendOrStop() {
        val svc = AgentService.instance
        if (svc?.isBusy == true) {
            svc.agent.stop()
            statusText?.text = "멈추는 중…"
            return
        }
        submit(input.text.toString())
    }

    private fun startVoice() {
        if (!Setup.ready(this)) { refreshSetup(); return }
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ko-KR")
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "mova에게 말씀하세요")
        try {
            @Suppress("DEPRECATION")
            startActivityForResult(intent, REQ_SPEECH)
        } catch (e: ActivityNotFoundException) {
            Toast.makeText(this, "음성 입력을 쓸 수 없어요. 글자로 입력해 주세요.", Toast.LENGTH_LONG).show()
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
        val svc = AgentService.instance
        if (!Setup.ready(this) || svc == null) { refreshSetup(); return }
        if (svc.isBusy) return
        input.setText("")
        svc.runCommand(cmd) // 기록에 명령 추가 + 실행 시작
        render()
        // 비서가 홈 화면/이전 앱을 보고 조작할 수 있도록 채팅 화면은 뒤로 보냄.
        // 진행 상황은 떠 있는 버튼 옆에 보이고, 결과는 다시 열면 여기에 남아 있어요.
        root.postDelayed({ moveTaskToBack(true) }, 350)
    }

    companion object {
        private const val REQ_SPEECH = 2001
        private val INK = Mova.INK
        private val MUTED = Mova.MUTED
        private val SOFT = Mova.SURFACE
        private val LINE = Mova.LINE
        private val SUGGESTIONS = listOf(
            "유튜브에서 아이유 노래 틀어 줘",
            "내일 아침 7시 알람 맞춰 줘",
            "와이파이 꺼 줘",
            "네이버에서 오늘 날씨 찾아서 알려 줘",
        )
    }
}
