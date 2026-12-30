package blue.heirloom.app

import android.content.Context
import android.opengl.GLES20
import android.opengl.GLSurfaceView
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import java.nio.ByteBuffer
import java.nio.ByteOrder
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10

/**
 * The water behind every screen: the same moving dye the website draws
 * (cloudflare/frontend/src/loom/water/fragmentShader.ts). Change one, change all
 * three. Drawn small and 30 times a second, because it is soft anyway and a
 * phone should not get warm. Still when the person, or the battery saver, asks
 * for less motion.
 *
 * A plain view under the Compose one, not inside it: inside, Compose stops
 * telling screen readers about part of the page (ScreenReaderTest).
 */
class WaterView(context: Context) : GLSurfaceView(context), GLSurfaceView.Renderer {
    private val still = Settings.Global.getFloat(context.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f
    private var program = 0
    private var width = 1f
    private var height = 1f
    private var flowing = false
    private var arrived = 0.0 // a first answer arrives as light, over a few seconds

    /** The member's own answers. Empty when nobody is signed in. */
    @Volatile var memories = MemoryWater()
        set(value) { if (value != field) { field = value; if (flowing) requestRender() } }
    private val power = context.getSystemService(PowerManager::class.java)
    private val corners = ByteBuffer.allocateDirect(24).order(ByteOrder.nativeOrder()).asFloatBuffer()
        .apply { put(floatArrayOf(-1f, -1f, 3f, -1f, -1f, 3f)); position(0) }
    private val tick = object : Runnable {
        override fun run() {
            if (!flowing) return
            requestRender()
            if (!still && !power.isPowerSaveMode) postDelayed(this, 33)
        }
    }

    init {
        setEGLContextClientVersion(2)
        setRenderer(this)
        renderMode = RENDERMODE_WHEN_DIRTY
        importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO
    }

    fun flow() { onResume(); flowing = true; removeCallbacks(tick); post(tick) }
    fun rest() { flowing = false; removeCallbacks(tick); onPause() }

    /** About one pixel per dp; the system stretches it. */
    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
        super.onSizeChanged(w, h, oldw, oldh)
        val density = resources.displayMetrics.density
        if (w > 0 && h > 0) holder.setFixedSize((w / density).toInt().coerceAtLeast(1), (h / density).toInt().coerceAtLeast(1))
    }

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        fun part(kind: Int, text: String) = GLES20.glCreateShader(kind).also { GLES20.glShaderSource(it, text); GLES20.glCompileShader(it) }
        val made = GLES20.glCreateProgram()
        GLES20.glAttachShader(made, part(GLES20.GL_VERTEX_SHADER, "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}"))
        GLES20.glAttachShader(made, part(GLES20.GL_FRAGMENT_SHADER, SOURCE))
        GLES20.glLinkProgram(made)
        val ok = IntArray(1)
        GLES20.glGetProgramiv(made, GLES20.GL_LINK_STATUS, ok, 0)
        if (ok[0] == 0) android.util.Log.w("Water", GLES20.glGetProgramInfoLog(made))
        program = if (ok[0] == 0) 0 else made // a phone that cannot draw it gets the plain ground
        GLES20.glClearColor(0.027f, 0.051f, 0.078f, 1f)
    }

    override fun onSurfaceChanged(gl: GL10?, w: Int, h: Int) {
        GLES20.glViewport(0, 0, w, h)
        width = w.toFloat(); height = h.toFloat()
    }

    override fun onDrawFrame(gl: GL10?) {
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT)
        if (program == 0) return
        GLES20.glUseProgram(program)
        val seconds = if (still) 8f else (SystemClock.elapsedRealtime() - BORN) / 1000f + 8f
        GLES20.glUniform3f(GLES20.glGetUniformLocation(program, "facts"), width, height, seconds)
        val w = memories
        arrived = if (still) 1.0 else arrived + ((if (w.currents.isEmpty()) 0 else 1) - arrived) * 0.024
        val cur = FloatArray(CURRENTS * 4)
        val tone = FloatArray(CURRENTS * 4)
        w.currents.forEachIndexed { i, c ->
            listOf(c.x, c.y, c.swirl * arrived, breath(c, seconds.toDouble()) * arrived).forEachIndexed { k, v -> cur[i * 4 + k] = v.toFloat() }
            c.colour.forEachIndexed { k, v -> tone[i * 4 + k] = (v * arrived).toFloat() }
        }
        GLES20.glUniform4f(GLES20.glGetUniformLocation(program, "more"), w.seedX.toFloat(), w.seedY.toFloat(), (w.full * arrived).toFloat(), 0f)
        GLES20.glUniform4fv(GLES20.glGetUniformLocation(program, "cur"), CURRENTS, cur, 0)
        GLES20.glUniform4fv(GLES20.glGetUniformLocation(program, "tone"), CURRENTS, tone, 0)
        val a = GLES20.glGetAttribLocation(program, "a")
        GLES20.glEnableVertexAttribArray(a)
        GLES20.glVertexAttribPointer(a, 2, GLES20.GL_FLOAT, false, 0, corners)
        GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, 3)
    }

    private companion object {
        val BORN = SystemClock.elapsedRealtime()
        const val SOURCE = """
precision highp float;
uniform vec3 facts;
uniform vec4 more;
uniform vec4 cur[8];
uniform vec4 tone[8];
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){
    vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
    return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),f.x), mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),f.x), f.y);
}
float fbm(vec2 p){
    float v=0.0,a=0.5; mat2 m=mat2(1.6,1.2,-1.2,1.6);
    for(int i=0;i<6;i++){ v+=a*noise(p); p=m*p; a*=0.5; }
    return v;
}
void main(){
    vec2 uv = gl_FragCoord.xy / facts.xy;
    vec2 p = vec2(uv.x*facts.x/facts.y, uv.y);
    float d = 1.0 - uv.y, t = facts.z*0.045;
    vec2 s = p; vec3 glow = vec3(0.0); float lit = 0.0;
    for (int i = 0; i < 8; i++) {
        vec4 m = cur[i];
        if (m.z == 0.0) continue;
        vec2 at = vec2(m.x*(facts.x/facts.y), m.y), v = s - at;
        float g = exp(-dot(v,v)*14.0/max((facts.x/facts.y), 0.45));
        float an = m.z*g*(0.85 + 0.3*m.w), cs = cos(an), sn = sin(an);
        s = at + vec2(cs*v.x - sn*v.y, sn*v.x + cs*v.y);
        float w = g*(0.30 + 0.70*m.w);
        glow += tone[i].xyz*w; lit += w;
    }
    s += more.xy;
    vec2 q = vec2(fbm(s*1.6 + vec2(0.0,-t)), fbm(s*1.6 + vec2(5.2,1.3) - vec2(0.0,t)));
    vec2 r = vec2(fbm(s*1.6 + 3.2*q + vec2(1.7,9.2)), fbm(s*1.6 + 3.2*q + vec2(8.3,2.8)));
    float dens = smoothstep(0.30, 0.92, fbm(s*1.9 + 3.6*r - vec2(0.0,t*1.4)));
    float ramp = clamp(d + (r.x-0.5)*0.22 + (q.y-0.5)*0.10, 0.0, 1.0);
    vec3 woad = vec3(0.32,0.54,0.60), iron = vec3(0.30,0.40,0.45), indigo = vec3(0.15,0.27,0.43);
    vec3 col = ramp < 0.42 ? mix(woad, iron, smoothstep(0.20,0.42,ramp)) : mix(iron, indigo, smoothstep(0.62,0.82,ramp));
    col = mix(col, glow/max(lit,0.001)*0.62, min(lit*1.6,1.0)*0.85);
    vec3 c = mix(vec3(0.026,0.066,0.090), col*2.0, dens*mix(1.05, 1.42, sqrt(max(uv.y,0.0))));
    c += glow * dens * 0.16;
    float caust = pow(max(fbm(vec2(p.x*9.0 + t*2.2, p.y*3.0 - t)), 0.0), 2.0);
    c += vec3(0.55,0.80,0.70) * caust * smoothstep(0.0,0.42,uv.y) * 0.17;
    c *= mix(0.92, 0.78, d) * smoothstep(1.45, 0.30, length(uv-0.5));
    c = (pow(max(c,vec3(0.0)), vec3(0.92))-0.5)*1.14 + 0.5;
    float own = min(more.z*7.0, 1.0);
    vec3 grey = vec3(0.299,0.587,0.114);
    c = max(mix(vec3(dot(c, grey)), c, mix(1.12, 1.38, own)), vec3(0.0));
    c /= 1.0 + own*2.1*max(dot(c, grey) - 0.20, 0.0); // folded by brightness, so the colour survives
    // The veil that keeps words readable: heaviest behind the text and under the clock.
    float veil = mix(mix(0.74, 0.58, own), mix(0.50, 0.24, own), smoothstep(0.35, 0.95, length((uv - vec2(0.5,0.62)) * vec2(1.0,1.1))));
    veil = mix(veil, 1.0, smoothstep(0.86, 1.0, uv.y));
    c = mix(c, vec3(0.027,0.051,0.078), veil);
    gl_FragColor = vec4(c, 1.0);
}
"""
    }
}
