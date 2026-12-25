package com.nadochain.lease;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.SweepGradient;
import android.graphics.drawable.Drawable;
import android.util.AttributeSet;
import android.view.View;

/** How much of the lease is left, at a glance: a ring that empties as the time runs, around the drop, on the engraving the
 *  website wears. Its words are the status lines under it, so a screen reader reads those and skips this. */
public final class Gauge extends View {
    private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG), track = new Paint(Paint.ANTI_ALIAS_FLAG), bar = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Path[] waves = new Path[12];
    private final RectF box = new RectF();
    private final Drawable face;
    private float level, goal;
    private ValueAnimator run;

    public Gauge(Context c, AttributeSet a) {
        super(c, a);
        face = c.getDrawable(R.drawable.ic_face);
        int accent = c.getColor(R.color.accent);
        line.setStyle(Paint.Style.STROKE); line.setColor(accent); line.setAlpha(70); line.setStrokeWidth(dp(.7f));
        track.setStyle(Paint.Style.STROKE); track.setColor(c.getColor(R.color.raised)); track.setStrokeWidth(dp(9));
        bar.setStyle(Paint.Style.STROKE); bar.setColor(accent); bar.setStrokeWidth(dp(9)); bar.setStrokeCap(Paint.Cap.ROUND);
    }
    private float dp(float v) { return v * getResources().getDisplayMetrics().density; }

    /** 0..1 of a whole lease; the ring moves there from where it stands. */
    void level(float to) {
        to = Math.max(0f, Math.min(1f, to));
        if (to == goal) return;
        goal = to;
        if (run != null) run.cancel();
        run = ValueAnimator.ofFloat(level, to).setDuration(900);
        run.setInterpolator(new android.view.animation.DecelerateInterpolator());
        run.addUpdateListener(a -> { level = (float) a.getAnimatedValue(); invalidate(); });
        run.start();
    }
    @Override protected void onDetachedFromWindow() { if (run != null) run.cancel(); level = goal; super.onDetachedFromWindow(); }

    // the engraving is worked out once per size, never per frame
    @Override protected void onSizeChanged(int w, int h, int ow, int oh) {
        float c = Math.min(w, h) / 2f, r = c - dp(8);
        box.set(w / 2f - r, h / 2f - r, w / 2f + r, h / 2f + r);
        for (int j = 0; j < waves.length; j++) {
            boolean outer = j < 6;
            float o = r - dp(outer ? 12 : 30), i = r - dp(outer ? 32 : 48);
            waves[j] = wave(w / 2f, h / 2f, (o + i) / 2, (o - i) / 2, outer ? 24 : 16, (float) (Math.PI * 2 * j / 6));
        }
        // the seam of the sweep sits at the top, where the ring starts
        SweepGradient g = new SweepGradient(w / 2f, h / 2f, getContext().getColor(R.color.accent), 0xFF35D6B4);
        android.graphics.Matrix m = new android.graphics.Matrix(); m.setRotate(-96, w / 2f, h / 2f); g.setLocalMatrix(m);
        bar.setShader(g);
        int f = Math.round(dp(104)), x = (w - f) / 2, y = (h - f) / 2;
        face.setBounds(x, y, x + f, y + f);
    }
    private static Path wave(float cx, float cy, float r, float a, int k, float phase) {
        Path p = new Path();
        for (int n = 0; n <= 360; n++) {
            double t = Math.PI * 2 * n / 360, q = r + a * Math.cos(k * t + phase);
            float x = (float) (cx + q * Math.cos(t)), y = (float) (cy + q * Math.sin(t));
            if (n == 0) p.moveTo(x, y); else p.lineTo(x, y);
        }
        return p;
    }
    @Override protected void onDraw(Canvas c) {
        for (Path p : waves) if (p != null) c.drawPath(p, line);
        c.drawOval(box, track);
        if (level > 0) c.drawArc(box, -90, 360 * level, false, bar);
        face.draw(c);
    }
}
