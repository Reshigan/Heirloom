package blue.heirloom.app

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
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

    @Test fun silenceAndNonsenseHaveNoShape() {
        assertNull(toLevels(emptyList()))
        assertNull(toLevels(List(100) { 0.001 }))
        assertNull(decodeShape(null))
        assertNull(decodeShape("f".repeat(63)))
        assertNull(decodeShape("F".repeat(64)))
        assertEquals(0.56, ringRadius(STILL, 8.0, 0.3), 1e-9) // still water: a plain circle
    }
}
