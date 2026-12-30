/* SPDX-License-Identifier: MIT
 * SPDX-FileCopyrightText: The Atoll authors
 *
 * iio-compass.sh: a stand-in for libssc's compass, loaded over the real library. While it is open it measures every
 * 30 ms what the file $STUB/compass has: HEADING ACCURACY. It has the property "accuracy" with STUB_ACCURACY=1 only. */
#include <gio/gio.h>
#include <stdio.h>

typedef struct { GObject parent; int accuracy; guint timer; } Compass;
typedef struct { GObjectClass parent; } CompassClass;
GType ssc_sensor_compass_get_type (void);
G_DEFINE_TYPE (Compass, ssc_sensor_compass, G_TYPE_OBJECT)
enum { PROP_NAME = 1, PROP_ACCURACY };

static void
get_property (GObject *object, guint id, GValue *value, GParamSpec *pspec)
{
	if (id == PROP_NAME)
		g_value_set_string (value, "stand-in");
	else
		g_value_set_int (value, ((Compass *) object)->accuracy);
}

static void
ssc_sensor_compass_class_init (CompassClass *klass)
{
	GObjectClass *object_class = G_OBJECT_CLASS (klass);

	object_class->get_property = get_property;
	g_object_class_install_property (object_class, PROP_NAME,
		g_param_spec_string ("name", NULL, NULL, NULL, G_PARAM_READABLE));
	if (g_getenv ("STUB_ACCURACY"))
		g_object_class_install_property (object_class, PROP_ACCURACY,
			g_param_spec_int ("accuracy", NULL, NULL, -1, 3, -1, G_PARAM_READABLE));
	g_signal_new ("measurement", G_TYPE_FROM_CLASS (klass), G_SIGNAL_RUN_FIRST, 0, NULL, NULL, NULL,
		      G_TYPE_NONE, 1, G_TYPE_FLOAT);
}

static void
ssc_sensor_compass_init (Compass *self)
{
	self->accuracy = -1;
}

static gboolean
measure (gpointer data)
{
	Compass *self = data;
	g_autofree char *path = g_build_filename (g_getenv ("STUB"), "compass", NULL);
	g_autofree char *line = NULL;
	float heading;

	if (g_file_get_contents (path, &line, NULL, NULL) && sscanf (line, "%f %d", &heading, &self->accuracy) == 2)
		g_signal_emit_by_name (self, "measurement", heading);
	return G_SOURCE_CONTINUE;
}

static void
note (const char *what)
{
	g_autofree char *path = g_build_filename (g_getenv ("STUB"), "calls", NULL);
	FILE *f = fopen (path, "a");

	fprintf (f, "%s\n", what);
	fclose (f);
}

gpointer
ssc_sensor_compass_new_sync (GCancellable *cancellable, GError **error)
{
	return g_object_new (ssc_sensor_compass_get_type (), NULL);
}

gboolean
ssc_sensor_compass_open_sync (Compass *self, GCancellable *cancellable, GError **error)
{
	gint64 until = g_get_monotonic_time () + 200000;

	note ("open");
	self->timer = g_timeout_add (30, measure, self);
	/* as libssc: the main loop runs while it waits for the sensor core, and measurements come in already */
	while (g_get_monotonic_time () < until)
		g_main_context_iteration (NULL, TRUE);
	return TRUE;
}

gboolean
ssc_sensor_compass_close_sync (Compass *self, GCancellable *cancellable, GError **error)
{
	/* the search for sensors closes one that was never open */
	if (self->timer)
		note ("close");
	g_clear_handle_id (&self->timer, g_source_remove);
	return TRUE;
}
