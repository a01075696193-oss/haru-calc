package com.haru.agent

import android.annotation.SuppressLint
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.content.res.ColorStateList
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.TextView
import kotlin.math.abs

/** 어느 앱 위에서나 떠 있는 mova 버튼 + 진행 상황 말풍선 (접근성 오버레이라 별도 권한이 필요 없음) */
class Overlay(private val svc: AgentService) {
    private val wm = svc.getSystemService(WindowManager::class.java)!!
    private val density = svc.resources.displayMetrics.density
    private fun dp(v: Int) = (v * density).toInt()

    private val root = LinearLayout(svc)
    private val bubble = ImageView(svc)
    private val status = TextView(svc)
    private val bubbleBg = GradientDrawable().apply { shape = GradientDrawable.OVAL }
    private var shown = false

    private val params = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
        PixelFormat.TRANSLUCENT,
    ).apply {
        gravity = Gravity.TOP or Gravity.START
        x = 0
        y = dp(220)
    }

    private val hideStatus = Runnable { status.visibility = View.GONE }

    init {
        root.orientation = LinearLayout.HORIZONTAL
        root.gravity = Gravity.CENTER_VERTICAL

        bubble.scaleType = ImageView.ScaleType.FIT_CENTER
        bubble.setPadding(dp(13), dp(13), dp(13), dp(13))
        bubble.background = bubbleBg
        bubble.elevation = dp(6).toFloat()
        bubble.contentDescription = "mova"
        setRunning(false)

        status.setTextColor(Mova.BG)
        status.textSize = 13f
        status.maxLines = 5
        status.maxWidth = (svc.resources.displayMetrics.widthPixels * 0.72).toInt()
        status.setPadding(dp(10), dp(6), dp(10), dp(6))
        status.background = GradientDrawable().apply {
            cornerRadius = dp(12).toFloat()
            setColor(0xF0323131.toInt())
        }
        status.visibility = View.GONE
        status.setOnClickListener { status.visibility = View.GONE }

        root.addView(bubble, LinearLayout.LayoutParams(dp(52), dp(52)).apply { setMargins(dp(4), dp(4), dp(4), dp(4)) })
        root.addView(status, LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT,
        ).apply { marginStart = dp(4) })

        setupDrag()
    }

    @SuppressLint("ClickableViewAccessibility")
    private fun setupDrag() {
        bubble.setOnTouchListener(object : View.OnTouchListener {
            var startX = 0
            var startY = 0
            var touchX = 0f
            var touchY = 0f
            var moved = false

            override fun onTouch(v: View, e: MotionEvent): Boolean {
                when (e.actionMasked) {
                    MotionEvent.ACTION_DOWN -> {
                        startX = params.x; startY = params.y
                        touchX = e.rawX; touchY = e.rawY
                        moved = false
                    }
                    MotionEvent.ACTION_MOVE -> {
                        val dx = e.rawX - touchX
                        val dy = e.rawY - touchY
                        if (abs(dx) + abs(dy) > dp(10)) moved = true
                        if (moved && shown) {
                            params.x = startX + dx.toInt()
                            params.y = startY + dy.toInt()
                            wm.updateViewLayout(root, params)
                        }
                    }
                    MotionEvent.ACTION_UP -> if (!moved) svc.onBubbleTap()
                }
                return true
            }
        })
    }

    fun show() {
        if (shown) return
        wm.addView(root, params)
        shown = true
    }

    fun hide() {
        if (!shown) return
        runCatching { wm.removeView(root) }
        shown = false
    }

    private var hiddenByUi = false
    private var hiddenForCapture = false

    fun setHidden(hidden: Boolean) {
        hiddenByUi = hidden; applyVisibility()
    }

    /** 스크린샷 찍는 동안만 숨김 */
    fun setCaptureHidden(hidden: Boolean) {
        hiddenForCapture = hidden; applyVisibility()
    }

    private fun applyVisibility() {
        root.visibility = if (hiddenByUi || hiddenForCapture) View.INVISIBLE else View.VISIBLE
    }

    fun setRunning(running: Boolean) {
        if (running) {
            bubble.setImageResource(R.drawable.ic_stop)
            bubble.imageTintList = ColorStateList.valueOf(Mova.BG)
            bubbleBg.setColor(Mova.INK)
            bubbleBg.setStroke(0, 0)
        } else {
            bubble.setImageResource(R.drawable.ic_mova_mark)
            bubble.imageTintList = ColorStateList.valueOf(Mova.INK)
            bubbleBg.setColor(Mova.BG)
            bubbleBg.setStroke(dp(1), Mova.LINE)
        }
    }

    fun setStatus(text: String, idle: Boolean = false) {
        status.text = text
        status.visibility = View.VISIBLE
        root.removeCallbacks(hideStatus)
        if (idle) root.postDelayed(hideStatus, 10_000)
    }

    /** 제스처를 보낼 때 버튼이 손가락을 가로채지 않도록 잠시 터치를 끔 */
    fun setTouchable(touchable: Boolean) {
        if (!shown) return
        val f = WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE
        params.flags = if (touchable) params.flags and f.inv() else params.flags or f
        runCatching { wm.updateViewLayout(root, params) }
    }
}
