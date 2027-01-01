package blue.heirloom.app

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** Against numbers the web's own voiceShape.ts produced (src/test/resources/web.json). */
class ShapeTest {
    private val web = File("src/test/resources/web.json").readText()
    private val shape = Regex("\"shape\": \"(\\w+)\"").find(web)!!.groupValues[1]

    @Test fun aRecordingEncodesToTheSameShapeAsOnTheWeb() {
        val samples = Regex("\"samples\": \\[([^]]*)]").find(web)!!.groupValues[1].split(',').map { it.trim().toDouble() }
        assertEquals(shape, encodeShape(toLevels(samples)!!))
        assertEquals(shape, encodeShape(decodeShape(shape)!!))
    }

    @Test fun everyRingIsWhereTheWebDrawsIt() {
        val levels = decodeShape(shape)!!
        val radii = Regex("\"ring\": ([\\d.]+),\\s*\"turn\": ([\\d.]+),\\s*\"radius\": ([\\d.]+)").findAll(web).toList()
        assertEquals(5, radii.size)
        radii.map { m -> m.groupValues.drop(1).map(String::toDouble) }.forEach { (ring, turn, radius) ->
            assertEquals(radius, ringRadius(levels, ring, turn), 1e-9)
        }
        // And on paper.
        assertEquals(Regex("\"path\": \"([^\"]*)\"").find(web)!!.groupValues[1], ringPath(levels, 8).take(60))
    }

    /**
     * The one level string the web, the iPhone and this app all check (review3/radius.txt): a quarter of the way
     * round, the rings are where cloudflare/frontend/scripts/check-voice-shape.mjs puts them. The old smoothstep gave 0.2227, 0.4484, 0.6503.
     */
    @Test fun theSharedLevelStringGivesTheSameRingsOnEveryPlatform() {
        val levels = decodeShape("850a61adaca5398524ebdca850ada951bcacfd718fc9ba849cddc751cbcba740")!!
        assertEquals(0.2231232512, ringRadius(levels, 0.0, 0.25), 1e-9)
        assertEquals(0.44543065173333335, ringRadius(levels, 4.0, 0.25), 1e-9)
        assertEquals(0.6412970338986668, ringRadius(levels, 8.0, 0.25), 1e-9)
    }

    /** The mark's small cuts, as make_drawables.py wrote them (the launch mark and the launcher's layers are PNGs from make_icons.mjs): between one-degree points no ring turns more than 6 degrees. */
    @Test fun noCutOfTheMarkHasAStaircase() {
        var worst = 0.0
        for (cut in listOf("mark_small", "mark_small_paper")) {
            val rings = Regex("strokeWidth=\"[\\d.]+\"[^>]*pathData=\"M([^\"]+)Z\"").findAll(File("src/main/res/drawable/$cut.xml").readText()).toList()
            assertTrue(cut, rings.isNotEmpty())
            for (ring in rings) {
                val p = ring.groupValues[1].split('L').map { xy -> xy.trim().split(' ').map(String::toDouble) }
                assertEquals(360, p.size)
                for (i in p.indices) {
                    val (a, b, c) = Triple(p[i], p[(i + 1) % 360], p[(i + 2) % 360])
                    val turn = Math.toDegrees(Math.atan2(c[1] - b[1], c[0] - b[0]) - Math.atan2(b[1] - a[1], b[0] - a[0]))
                    worst = maxOf(worst, Math.abs(((turn + 540) % 360) - 180))
                }
            }
        }
        println("worst turn between one-degree points: $worst degrees")
        assertTrue("a ring turns $worst degrees in one step", worst <= 6.0)
    }

    @Test fun silenceAndNonsenseHaveNoShape() {
        assertNull(toLevels(emptyList()))
        assertNull(toLevels(List(100) { 0.001 }))
        assertNull(decodeShape(null))
        assertNull(decodeShape("f".repeat(63)))
        assertNull(decodeShape("F".repeat(64)))
        assertEquals(0.56, ringRadius(STILL, 8.0, 0.3), 1e-9) // still water: a plain circle
    }
}
