package com.haru.agent

import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.res.ColorStateList
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.speech.RecognizerIntent
import android.text.Editable
import android.text.InputType
import android.text.TextWatcher
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast

/**
 * 떠 있는 mova 버튼을 누르면 지금 화면 위에 뜨는 빠른 채팅 창.
 * 할 일을 적어 보내면 창이 닫히고, 비서가 지금 보던 화면에서 바로 일을 시작합니다.
 * (🎤를 누르면 시스템 음성 입력으로도 말할 수 있어요.)
 */
class ListenActivity : Activity(), Agent.Listener {

    private lateinit var root: FrameLayout
    private lateinit var list: LinearLayout
    private lateinit var scroll: MaxHeightScrollView
    private lateinit var input: EditText
    private lateinit var sendBtn: ImageButton
    private val sendBg = GradientDrawable().apply { shape = GradientDrawable.OVAL }
    private var statusText: TextView? = null
    private var submitted = false

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (!Setup.ready(this)) {
            openFullChat()
            return
        }
        buildUi()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        submitted = false
        if (::list.isInitialized) render()
    }

    override fun onResume() {
        super.onResume()
        if (!::list.isInitialized) return
        AgentService.instance?.uiListener = this
        AgentService.instance?.setBubbleHidden(true)
        render()
        input.requestFocus()
        input.postDelayed({
            getSystemService(InputMethodManager::class.java)?.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT)
        }, 150)
    }

    override fun onPause() {
        super.onPause()
        val svc = AgentService.instance
        if (svc?.uiListener === this) svc.uiListener = null
        svc?.setBubbleHidden(false)
    }

    override fun onStatus(text: String) {
        runOnUiThread { if (statusText == null) render() else statusText?.text = text }
    }

    override fun onFinished(reply: String) {
        runOnUiThread { render() }
    }

    // ─────────────── 화면 ───────────────

    private fun buildUi() {
        root = FrameLayout(this).apply {
            // 바깥(어두운 부분)을 누르면 닫힘
            setOnClickListener { finish() }
        }

        val panel = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(16), dp(10), dp(16), dp(12))
            background = GradientDrawable().apply {
                setColor(Mova.BG)
                cornerRadii = floatArrayOf(
                    dp(26).toFloat(), dp(26).toFloat(), dp(26).toFloat(), dp(26).toFloat(), 0f, 0f, 0f, 0f,
                )
            }
            isClickable = true // 패널 안을 눌러도 닫히지 않게
        }

        // 손잡이
        panel.addView(View(this).apply {
            background = GradientDrawable().apply { setColor(Mova.LINE); cornerRadius = dp(3).toFloat() }
        }, LinearLayout.LayoutParams(dp(38), dp(5)).apply { gravity = Gravity.CENTER_HORIZONTAL; bottomMargin = dp(8) })

        // 머리줄: mova 로고 + 전체 화면으로 열기
        val header = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL }
        header.addView(ImageView(this).apply {
            setImageResource(R.drawable.ic_mova_word)
            imageTintList = ColorStateList.valueOf(Mova.INK)
            adjustViewBounds = true
        }, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(18)))
        header.addView(TextView(this).apply {
            text = " ai"
            textSize = 15f
            setTextColor(Mova.MUTED)
        }, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        header.addView(TextView(this).apply {
            text = "전체 대화"
            textSize = 13f
            setTextColor(Mova.INK)
            setPadding(dp(12), dp(6), dp(12), dp(6))
            background = GradientDrawable().apply { setColor(Mova.SURFACE); cornerRadius = dp(14).toFloat() }
            setOnClickListener { openFullChat() }
        })
        panel.addView(header, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(40)))

        // 최근 대화
        scroll = MaxHeightScrollView(this, (resources.displayMetrics.heightPixels * 0.38).toInt())
        list = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(0, dp(4), 0, dp(4))
        }
        scroll.addView(list)
        panel.addView(scroll, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))

        // 입력창
        val composer = LinearLayout(this).apply {
            gravity = Gravity.CENTER_VERTICAL
            setPadding(dp(16), dp(4), dp(6), dp(4))
            background = GradientDrawable().apply {
                setColor(Mova.CARD); cornerRadius = dp(26).toFloat(); setStroke(dp(1), Mova.LINE)
            }
        }
        input = EditText(this).apply {
            hint = "mova에게 일 시키기"
            setHintTextColor(Mova.MUTED)
            setTextColor(Mova.INK)
            textSize = 16f
            background = null
            maxLines = 4
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_MULTI_LINE
            setPadding(0, dp(10), 0, dp(10))
            addTextChangedListener(object : TextWatcher {
                override fun beforeTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun onTextChanged(s: CharSequence?, a: Int, b: Int, c: Int) {}
                override fun afterTextChanged(s: Editable?) = updateSend()
            })
        }
        val mic = ImageButton(this).apply {
            setImageResource(R.drawable.ic_mic)
            imageTintList = ColorStateList.valueOf(Mova.MUTED)
            background = null
            contentDescription = "음성으로 말하기"
            setOnClickListener { startVoice() }
        }
        sendBtn = ImageButton(this).apply {
            background = sendBg
            imageTintList = ColorStateList.valueOf(Mova.BG)
            contentDescription = "보내기"
            setOnClickListener { onSendOrStop() }
        }
        composer.addView(input, LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f))
        composer.addView(mic, LinearLayout.LayoutParams(dp(42), dp(42)))
        composer.addView(sendBtn, LinearLayout.LayoutParams(dp(40), dp(40)).apply { marginStart = dp(2) })
        panel.addView(composer, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
            topMargin = dp(8)
        })

        root.addView(panel, FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM,
        ))
        setContentView(root)
        fitSystemBars(root, includeTop = false)
        updateSend()
    }

    private fun render() {
        list.removeAllViews()
        statusText = null
        val msgs = ChatStore.all().takeLast(6)
        val busy = AgentService.instance?.isBusy == true
        if (msgs.isEmpty() && !busy) {
            list.addView(TextView(this).apply {
                text = "지금 보고 있는 화면에서 할 일을 적어 주세요.\n예: 이 앱 로그아웃해 줘"
                textSize = 14f
                setTextColor(Mova.MUTED)
                setLineSpacing(0f, 1.2f)
                setPadding(dp(2), dp(6), 0, dp(6))
            })
        }
        for (m in msgs) {
            val tv = TextView(this).apply {
                text = m.text
                textSize = 15f
                setTextColor(Mova.INK)
                setLineSpacing(0f, 1.2f)
            }
            if (m.who == ChatStore.Who.USER) {
                tv.setPadding(dp(14), dp(8), dp(14), dp(8))
                tv.background = GradientDrawable().apply { setColor(Mova.SURFACE); cornerRadius = dp(18).toFloat() }
                list.addView(tv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    gravity = Gravity.END; setMargins(dp(48), dp(6), 0, dp(4))
                })
            } else {
                tv.setPadding(dp(2), dp(4), dp(8), dp(4))
                list.addView(tv, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT).apply {
                    setMargins(0, dp(4), 0, dp(6))
                })
            }
        }
        if (busy) {
            val row = LinearLayout(this).apply { gravity = Gravity.CENTER_VERTICAL; setPadding(dp(2), dp(6), 0, dp(6)) }
            row.addView(ProgressBar(this).apply {
                isIndeterminate = true
                indeterminateTintList = ColorStateList.valueOf(Mova.MUTED)
            }, LinearLayout.LayoutParams(dp(14), dp(14)))
            val t = TextView(this).apply {
                text = "작업 중…"
                textSize = 13f
                setTextColor(Mova.MUTED)
                setPadding(dp(8), 0, 0, 0)
            }
            row.addView(t)
            list.addView(row)
            statusText = t
        }
        updateSend()
        scroll.post { scroll.fullScroll(View.FOCUS_DOWN) }
    }

    private fun updateSend() {
        if (!::sendBtn.isInitialized) return
        val busy = AgentService.instance?.isBusy == true
        val hasText = input.text.isNotBlank()
        if (busy) {
            sendBtn.setImageResource(R.drawable.ic_stop)
            sendBg.setColor(Mova.INK)
            sendBtn.isEnabled = true
        } else {
            sendBtn.setImageResource(R.drawable.ic_send)
            sendBg.setColor(if (hasText) Mova.INK else Mova.DISABLED)
            sendBtn.isEnabled = hasText
        }
    }

    // ─────────────── 보내기 ───────────────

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
        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "ko-KR")
            .putExtra(RecognizerIntent.EXTRA_PROMPT, "mova에게 말씀하세요")
            .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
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
        val command = text.trim()
        if (command.isEmpty() || submitted) return
        val svc = AgentService.instance
        if (svc == null || !Setup.ready(this)) {
            Toast.makeText(this, "설정을 먼저 마쳐 주세요", Toast.LENGTH_LONG).show()
            openFullChat()
            return
        }
        if (svc.isBusy) return
        submitted = true
        getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(input.windowToken, 0)
        finish()
        @Suppress("DEPRECATION")
        overridePendingTransition(0, 0)
        // 창이 닫혀 원래 화면이 다시 보인 뒤에 시작
        svc.main.postDelayed({ svc.runCommand(command) }, 250)
    }

    private fun openFullChat() {
        startActivity(Intent(this, ChatActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        finish()
    }

    companion object {
        private const val REQ_SPEECH = 1001
    }
}
