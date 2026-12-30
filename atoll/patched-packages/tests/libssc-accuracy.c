/* SPDX-License-Identifier: MIT
 * SPDX-FileCopyrightText: The Atoll authors
 *
 * libssc-accuracy.sh: hands reports of the sensor core to libssc's compass and reads the heading's accuracy as an
 * application does. The compass's source is taken in as a whole, for its handler of reports is static. */
#include "libssc-sensor-compass.c"

static int fails;

static void
check (const char *what, int got, int want)
{
	if (got == want) {
		printf ("  ok: %s: %d\n", what, got);
	} else {
		printf ("  FAIL: %s: %d, not %d\n", what, got, want);
		fails++;
	}
}

static int
accuracy (SSCSensorCompass *sensor)
{
	int v = -99;

	g_object_get (sensor, "accuracy", &v, NULL);
	return v;
}

static int measured, before_that, at_signal, notified;

static void
measurement (SSCSensorCompass *sensor, gfloat heading, gpointer data)
{
	measured++;
	before_that = at_signal;
	at_signal = accuracy (sensor);
}

static void
notify (SSCSensorCompass *sensor, GParamSpec *pspec, gpointer data)
{
	notified++;
}

static void
report (SSCSensorCompass *sensor, guint64 uid, int n, int value)
{
	SscRotationvectorResponse msg = SSC_ROTATIONVECTOR_RESPONSE__INIT;
	float rotation[4] = { 0, 0, 0, 1 };
	GArray *buf = g_array_new (FALSE, FALSE, 1);

	msg.n_rotation = n;
	msg.rotation = rotation;
	msg.accuracy = value;
	g_array_set_size (buf, ssc_rotationvector_response__get_packed_size (&msg));
	ssc_rotationvector_response__pack (&msg, (uint8_t *) buf->data);
	report_received (NULL, SSC_MSG_REPORT_MEASUREMENT, uid, uid, buf, sensor);
	g_array_unref (buf);
}

static void
settle (void)
{
	while (g_main_context_iteration (NULL, FALSE));
}

int
main (void)
{
	const int in[] = { 0, 1, 2, 3, 3, 7, -5 }, want[] = { 0, 1, 2, 3, 3, 3, 0 };
	SSCSensorCompass *sensor = g_object_new (SSC_TYPE_SENSOR_COMPASS, SSC_SENSOR_UID_HIGH, (guint64) 5,
						 SSC_SENSOR_UID_LOW, (guint64) 5, NULL);
	char what[64];

	if (!g_object_class_find_property (G_OBJECT_GET_CLASS (sensor), "accuracy")) {
		puts ("no accuracy");
		g_object_unref (sensor);
		return 3;
	}
	g_signal_connect (sensor, "measurement", G_CALLBACK (measurement), NULL);
	g_signal_connect (sensor, "notify::accuracy", G_CALLBACK (notify), NULL);

	check ("before a measurement", accuracy (sensor), -1);
	for (guint i = 0; i < G_N_ELEMENTS (in); i++) {
		report (sensor, 5, 4, in[i]);
		settle ();
		snprintf (what, sizeof what, "the sensor core says %d, read in the signal", in[i]);
		check (what, at_signal, want[i]);
	}
	check ("measurements", measured, G_N_ELEMENTS (in));
	check ("changes told, not the ones that are none", notified, 5);

	/* two reports before the program gets to run: each signal has its own */
	report (sensor, 5, 4, 1);
	report (sensor, 5, 4, 2);
	settle ();
	check ("the first of two at once", before_that, 1);
	check ("the second", at_signal, 2);

	measured = 0;
	report (sensor, 6, 4, 3);
	report (sensor, 5, 3, 3);
	settle ();
	check ("another sensor's report, and one without a rotation: measurements", measured, 0);
	check ("and the accuracy stays", accuracy (sensor), 2);

	g_object_unref (sensor);
	return fails ? 1 : 0;
}
