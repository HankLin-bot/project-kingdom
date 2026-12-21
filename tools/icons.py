import cairocffi as cairo, math, sys
out=sys.argv[1]
def icon(size, maskable, path):
    s=cairo.ImageSurface(cairo.FORMAT_ARGB32,size,size); c=cairo.Context(s); k=size/512
    if maskable:
        c.set_source_rgb(0.18,0.29,0.16); c.paint(); sc=0.72
    else:
        r=90*k; c.new_sub_path()
        for (x,y,a) in [(size-r,r,-90),(size-r,size-r,0),(r,size-r,90),(r,r,180)]:
            c.arc(x,y,r,math.radians(a),math.radians(a+90))
        c.close_path(); g=cairo.LinearGradient(0,0,0,size); g.add_color_stop_rgb(0,0.33,0.55,0.27); g.add_color_stop_rgb(1,0.16,0.27,0.14); c.set_source(g); c.fill(); sc=0.86
    c.translate(size/2,size/2); c.scale(sc*k,sc*k); c.translate(-256,-256)
    # iso ground
    c.move_to(256,330); c.line_to(440,422); c.line_to(256,500); c.line_to(72,422); c.close_path(); c.set_source_rgb(0.5,0.75,0.3); c.fill()
    # castle body
    c.set_source_rgb(0.62,0.64,0.69); c.rectangle(150,210,212,220); c.fill()
    for x in (130,322):
        c.set_source_rgb(0.55,0.57,0.62); c.rectangle(x,170,60,260); c.fill()
        c.set_source_rgb(0.76,0.26,0.22); c.move_to(x-12,172); c.line_to(x+72,172); c.line_to(x+30,96); c.close_path(); c.fill()
    for i in range(5):
        c.set_source_rgb(0.62,0.64,0.69); c.rectangle(158+i*42,190,26,24); c.fill()
    c.set_source_rgb(0.24,0.16,0.08); c.arc(256,380,38,math.pi,0); c.line_to(294,430); c.line_to(218,430); c.close_path(); c.fill()
    c.set_source_rgb(0.95,0.8,0.35); c.move_to(256,60); c.line_to(256,140); c.set_line_width(6); c.stroke()
    c.move_to(256,62); c.line_to(310,80); c.line_to(256,98); c.close_path(); c.fill()
    s.write_to_png(path)
icon(192,False,out+'/icon-192.png'); icon(512,False,out+'/icon-512.png'); icon(512,True,out+'/icon-512-maskable.png')
